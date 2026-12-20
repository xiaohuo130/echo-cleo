//! 知识回响 · Echo Cleo 的 Tauri 桌面入口。
//!
//! 三件事：
//! 1. `fetch_audio`：由 Rust 取音频字节，避开 WebView 的跨域与自动播放限制。
//! 2. 托盘常驻：点 × 只是把窗口收进右下角托盘，进程继续跑，复习提醒才活得下去；
//!    真正退出走托盘菜单的「退出（停止提醒）」。
//! 3. 小窗与系统提醒共用主窗口的一份任务，收起后仍由原生时钟唤醒检查。

mod companion;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WindowEvent,
};

/// 由 Rust 侧下载音频字节，避开 WebView 的跨域与自动播放限制。
#[tauri::command]
async fn fetch_audio(url: String) -> Result<Vec<u8>, String> {
    let response = reqwest::get(&url).await.map_err(|err| err.to_string())?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status()));
    }
    let bytes = response.bytes().await.map_err(|err| err.to_string())?;
    Ok(bytes.to_vec())
}

/// 把主窗口叫回前台：取消最小化、显示、抢焦点。
fn bring_main_to_front(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        companion::publish(app, false);
        let _ = app.emit_to("companion", "echo:fold", ());
    }
}

/// 用系统默认浏览器打开外链。
///
/// Tauri 的 WebView 不会把 `<a target="_blank">` 交给系统浏览器（点了没反应），
/// 所以问名页 / 设置页 / 接入教程的外链都走这个命令。
#[tauri::command]
fn open_external(url: String) {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return;
    }
    #[cfg(target_os = "windows")]
    {
        // cmd start 的第一个空参数是窗口标题占位，必须给，否则会把 URL 当标题
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", "", url.as_str()])
            .spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = std::process::Command::new("open").arg(url.as_str()).spawn();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = std::process::Command::new("xdg-open")
            .arg(url.as_str())
            .spawn();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(companion::Background::default())
        /* 单实例：第二次双击不再起新进程，只把已经开着的窗口叫回前台 */
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            bring_main_to_front(app);
        }))
        .invoke_handler(tauri::generate_handler![
            fetch_audio,
            open_external,
            companion::desktop_background,
            companion::desktop_open,
            companion::desktop_fold,
            companion::desktop_notify,
            companion::companion_frame,
            companion::companion_drag
        ])
        .setup(|app| {
            let show = MenuItem::with_id(app, "show", "打开知识回响", true, None::<&str>)?;
            let book = MenuItem::with_id(app, "book", "打开桌面手账", true, None::<&str>)?;
            let settings = MenuItem::with_id(app, "settings", "桌宠与提醒…", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出（停止提醒）", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &book, &settings, &quit])?;

            // 托盘使用单独的小尺寸图稿，固定编入程序，与个人头像、桌宠模式无关。
            let tray = TrayIconBuilder::with_id("main-tray")
                .tooltip("知响 · 今日手账与提醒")
                .icon(tauri::include_image!("icons/companion/tray.png"))
                .show_menu_on_left_click(false)
                .menu(&menu)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => bring_main_to_front(app),
                    "book" => {
                        let _ = app.emit_to("companion", "echo:journal", ());
                    }
                    "settings" => companion::desktop_open(app.clone(), true),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        bring_main_to_front(tray.app_handle());
                    }
                });

            tray.build(app)?;
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_secs(10));
                if handle.get_webview_window("main").is_none() {
                    break;
                }
                companion::publish(&handle, companion::background(&handle));
                let _ = handle.emit_to("main", "echo:tick", ());
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            let app = window.app_handle();
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    let _ = window.hide();
                    if window.label() == "main" {
                        companion::publish(app, true);
                    } else {
                        let _ = app.emit_to("companion", "echo:close", ());
                    }
                }
                WindowEvent::Resized(_) | WindowEvent::Focused(true)
                    if window.label() == "main" =>
                {
                    companion::publish(app, companion::background(app));
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("启动知识回响失败");
}
