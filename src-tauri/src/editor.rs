//! Редактор: обычное окно. Создаётся при открытии и выгружается при закрытии.
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::strings;

const LABEL: &str = "editor";

/// Страница обоев зовёт пользователя, когда файл не открылся
#[tauri::command]
pub fn open_editor(app: AppHandle) {
    open(&app);
}

pub fn open(app: &AppHandle) {
    let app = app.clone();
    // Создание окна прямо в обработчике меню на Windows может зависнуть
    std::thread::spawn(move || {
        if let Some(window) = app.get_webview_window(LABEL) {
            let _ = window.unminimize();
            let _ = window.set_focus();
            return;
        }
        let mut builder = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("editor.html".into()))
            .title(strings::APP_NAME)
            .inner_size(1280.0, 800.0)
            .min_inner_size(760.0, 480.0)
            .center();
        if let Some(dir) = crate::storage::webview_dir() {
            builder = builder.data_directory(dir);
        }
        #[cfg(windows)]
        let builder = builder.additional_browser_args(&crate::wallpaper::browser_args());
        if let Err(error) = builder.build() {
            eprintln!("editor: {error}");
        }
    });
}
