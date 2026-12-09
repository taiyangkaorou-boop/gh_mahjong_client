mod diagnostics;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_websocket::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let log = diagnostics::LogStore::new(app.path().app_log_dir()?);
            log.install_panic_hook();
            app.manage(log);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![diagnostics::append_log, diagnostics::read_log])
        .run(tauri::generate_context!())
        .expect("failed to run GB Mahjong");
}
