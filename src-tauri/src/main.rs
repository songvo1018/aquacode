#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod editor;
mod monitor;
mod storage;
mod strings;
mod tray;
mod wallpaper;

#[cfg_attr(windows, path = "desktop/windows.rs")]
#[cfg_attr(target_os = "macos", path = "desktop/macos.rs")]
mod desktop;

use tauri::{Manager, RunEvent};

fn main() {
    let builder = tauri::Builder::default()
        // Вторая копия просто завершается. Плагин должен быть первым
        .plugin(tauri_plugin_single_instance::init(|_, _, _| {}))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_dialog::init());
    #[cfg(target_os = "macos")]
    let builder = builder.plugin(tauri_plugin_desktop_underlay::init());

    builder
        .invoke_handler(tauri::generate_handler![
            storage::load_aquarium,
            storage::save_aquarium,
            storage::set_aside_aquarium,
            storage::list_aquariums,
            storage::delete_aquarium,
            storage::export_aquarium,
            editor::open_editor,
            wallpaper::get_quality,
            monitor::list_monitors,
            monitor::set_monitor,
        ])
        .setup(|app| {
            app.manage(storage::Storage::new(storage::data_dir(app.handle())?.join("aquariums"))?);
            app.manage(wallpaper::Control::new(
                wallpaper::load_quality(app.handle()),
                monitor::load_selection(app.handle()),
            ));
            tray::create(app)?;
            wallpaper::start(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to start")
        .run(|_, event| match event {
            // Перезапуск Проводника уничтожает окно, но программа должна жить
            RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
            RunEvent::Exit => desktop::restore(),
            _ => {}
        });
}
