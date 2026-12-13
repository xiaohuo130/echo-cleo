// Windows 上 release 构建不弹控制台窗口；debug 保留控制台方便看日志。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    echo_cleo_lib::run()
}
