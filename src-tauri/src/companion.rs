//! 可莉欧与风铃共用一个无边框小窗。只有主窗口写手账。
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

#[derive(Default)]
pub struct Background(AtomicBool);

pub fn background(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .map(|w| !w.is_visible().unwrap_or(true) || w.is_minimized().unwrap_or(false))
        .unwrap_or(false)
}

pub fn publish(app: &AppHandle, hidden: bool) {
    if app.state::<Background>().0.swap(hidden, Ordering::Relaxed) != hidden {
        let _ = app.emit_to("companion", "echo:background", hidden);
    }
}

#[tauri::command]
pub fn desktop_background(app: AppHandle) -> bool {
    background(&app)
}

#[tauri::command]
pub fn desktop_open(app: AppHandle, settings: bool) {
    super::bring_main_to_front(&app);
    if settings {
        let _ = app.emit_to("main", "echo:settings", ());
    }
}

#[tauri::command]
pub fn desktop_fold(app: AppHandle) -> Result<(), String> {
    if let Some(main) = app.get_webview_window("main") {
        main.hide().map_err(|e| e.to_string())?;
        publish(&app, true);
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Frame {
    Hidden,
    Edge,
    Journal,
}

#[derive(Deserialize, Serialize, Copy, Clone)]
pub struct Point {
    x: i32,
    y: i32,
}

/// WebView2 很快松手时，系统的 start_dragging 可能尚未开始。
/// 直接用按下处相对于小窗的位置作为抓手，移动和松手都能落在光标下。
#[tauri::command]
pub fn companion_drag(window: WebviewWindow, grip: Point) -> Result<Point, String> {
    if window.label() != "companion" {
        return Err("只能拖动桌面手账".into());
    }
    let cursor = window.cursor_position().map_err(|e| e.to_string())?;
    let monitor = window
        .monitor_from_point(cursor.x, cursor.y)
        .ok()
        .flatten()
        .or_else(|| window.current_monitor().ok().flatten())
        .ok_or("没有可用显示器")?;
    let area = monitor.work_area();
    let scaled = |v: i32| (v as f64 * monitor.scale_factor()).round() as i32;
    let x = fit(
        cursor.x.round() as i32 - scaled(grip.x.clamp(0, 96)),
        area.position.x,
        area.position.x + area.size.width as i32 - scaled(96),
    );
    let y = fit(
        cursor.y.round() as i32 - scaled(grip.y.clamp(0, 124)),
        area.position.y,
        area.position.y + area.size.height as i32 - scaled(124),
    );
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())?;
    Ok(Point { x, y })
}

fn fit(value: i32, first: i32, last: i32) -> i32 {
    value.clamp(first, last.max(first))
}

/// 屏幕坐标是物理像素，尺寸随所在屏幕缩放。展开时保留入口原来的锚点。
#[tauri::command]
pub fn companion_frame(
    window: WebviewWindow,
    frame: Frame,
    anchor: Option<Point>,
    focus: bool,
) -> Result<(), String> {
    if window.label() != "companion" {
        return Err("只允许调节桌面手账".into());
    }
    if matches!(frame, Frame::Hidden) {
        window.hide().map_err(|e| e.to_string())?;
        // 被动显示走了 SW_SHOWNOACTIVATE，窗口库的可见性缓存可能仍是隐藏。
        // 配对隐藏原生窗口，避免留下会遮挡鼠标的透明区域。
        #[cfg(windows)]
        {
            use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};
            let hwnd = window.hwnd().map_err(|e| e.to_string())?;
            // SAFETY: 只处理传入的本实例 companion 窗口。
            unsafe {
                let _ = ShowWindow(hwnd, SW_HIDE);
            }
        }
        return Ok(());
    }
    let owner = anchor.and_then(|p| {
        window
            .monitor_from_point(p.x as f64 + 32., p.y as f64 + 40.)
            .ok()
            .flatten()
    });
    let m = owner
        .or_else(|| window.primary_monitor().ok().flatten())
        .ok_or("没有可用显示器")?;
    let rect = m.work_area();
    let px = |v: f64| (v * m.scale_factor()).round() as i32;
    let (left, top) = (rect.position.x, rect.position.y);
    let (right, bottom) = (left + rect.size.width as i32, top + rect.size.height as i32);
    let (ew, eh) = (px(96.), px(124.));
    let edge = anchor.unwrap_or(Point {
        x: right - ew,
        y: top + ((bottom - top - eh) as f32 * 0.62) as i32,
    });
    let ex = fit(edge.x, left, right - ew);
    let ey = fit(edge.y, top, bottom - eh);
    let (x, y, w, h) = match frame {
        Frame::Journal => {
            let w = px(354.).min(right - left);
            let h = px(574.).min(bottom - top);
            let x = if ex + ew / 2 >= left + (right - left) / 2 {
                ex + ew - w
            } else {
                ex
            };
            (
                fit(x, left, right - w),
                fit(ey + (eh - h) / 2, top, bottom - h),
                w,
                h,
            )
        }
        _ => (ex, ey, ew, eh),
    };
    window
        .set_size(PhysicalSize::new(w as u32, h as u32))
        .map_err(|e| e.to_string())?;
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())?;
    if focus {
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    } else if !window.is_visible().unwrap_or(false) {
        // 被动提醒时不抢走用户正在输入的窗口。
        #[cfg(windows)]
        {
            let hwnd = window.hwnd().map_err(|e| e.to_string())?;
            use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
            // SAFETY: hwnd 属于当前实例的 companion 窗口，调用期间持有该窗口。
            unsafe {
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            }
        }
        #[cfg(not(windows))]
        window.show().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(windows)]
fn xml_escape(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() && !matches!(c, '\u{fffe}' | '\u{ffff}'))
        .take(160)
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

#[cfg(windows)]
fn toast_document(
    title: &str,
    body: &str,
    sound: bool,
) -> windows::core::Result<windows::Data::Xml::Dom::XmlDocument> {
    use windows::{core::HSTRING, Data::Xml::Dom::XmlDocument};
    let xml = XmlDocument::new()?;
    let audio = if sound {
        ""
    } else {
        "<audio silent=\"true\"/>"
    };
    xml.LoadXml(&HSTRING::from(format!(
        "<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual>{}</toast>",
        xml_escape(title), xml_escape(body), audio
    )))?;
    Ok(xml)
}

/// Windows 自己显示通知。仅在用户点通知时恢复主页，沿用安装器的应用标识。
#[cfg(windows)]
fn toast(app: &AppHandle, title: &str, body: &str, sound: bool) -> Result<(), String> {
    use windows::{
        core::{IInspectable, HSTRING},
        Foundation::TypedEventHandler,
        UI::Notifications::{NotificationSetting, ToastNotification, ToastNotificationManager},
    };
    let fail = |e: windows::core::Error| e.to_string();
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(
        app.config().identifier.as_str(),
    ))
    .map_err(fail)?;
    if notifier.Setting().map_err(fail)? != NotificationSetting::Enabled {
        return Err("Windows 已关闭知响通知，请在系统设置中允许通知。".into());
    }
    let xml = toast_document(title, body, sound).map_err(fail)?;
    let notice = ToastNotification::CreateToastNotification(&xml).map_err(fail)?;
    let handle = app.clone();
    notice
        .Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(
            move |_, _| {
                super::bring_main_to_front(&handle);
                Ok(())
            },
        ))
        .map_err(fail)?;
    notifier.Show(&notice).map_err(fail)
}

#[tauri::command]
pub fn desktop_notify(
    app: AppHandle,
    title: String,
    body: String,
    sound: bool,
) -> Result<(), String> {
    #[cfg(windows)]
    return toast(&app, &title, &body, sound);
    #[cfg(not(windows))]
    {
        let _ = (app, title, body, sound);
        Err("当前系统暂不支持原生通知，请改用小窗。".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn negative_monitor_and_small_desktop() {
        assert_eq!(fit(-2050, -1920, -96), -1920);
        assert_eq!(fit(0, -1920, -96), -96);
        assert_eq!(fit(300, 50, 40), 50);
    }
    #[cfg(windows)]
    #[test]
    fn notification_escapes_input() {
        assert_eq!(xml_escape("A & B <课>\u{0}"), "A &amp; B &lt;课&gt;");
    }
    #[cfg(windows)]
    #[test]
    fn windows_accepts_both_notification_templates_without_showing_them() {
        use windows::UI::Notifications::ToastNotification;
        for sound in [true, false] {
            let xml = toast_document("高等数学 & <考试>", "09:00–10:00 · 还有 10 分钟开始", sound)
                .unwrap();
            let content = xml.GetXml().unwrap().to_string();
            assert_eq!(content.contains("silent=\"true\""), !sound);
            assert!(ToastNotification::CreateToastNotification(&xml).is_ok());
        }
    }
}
