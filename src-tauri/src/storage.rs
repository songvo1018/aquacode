//! Файлы аквариумов на диске. Содержимое разбирает ядро, здесь только сохранность.
use std::fs::{self, File};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::strings;

const ACTIVE: &str = "active.txt";

pub struct Storage {
    dir: PathBuf,
    /// Записи идут по одной
    lock: Mutex<()>,
}

#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Loaded {
    id: Option<String>,
    text: Option<String>,
    previous: Option<String>,
}

/// AQUACODE_DATA уводит все данные программы в другую папку: так проверки не трогают аквариум пользователя.
fn override_dir() -> Option<PathBuf> {
    std::env::var_os("AQUACODE_DATA").map(PathBuf::from)
}

/// Хранилище страниц. None – обычное место
pub fn webview_dir() -> Option<PathBuf> {
    override_dir().map(|dir| dir.join("webview"))
}

pub fn data_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    match override_dir() {
        Some(dir) => Ok(dir),
        None => app.path().app_data_dir(),
    }
}

/// Полная запись во временный файл, затем замена: обрыв не трогает прежний файл.
fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut name = path.as_os_str().to_owned();
    name.push(".tmp");
    let temporary = PathBuf::from(name);
    let mut file = File::create(&temporary)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    fs::rename(&temporary, path)
}

/// Повреждённый файл тоже нужно вернуть, чтобы ядро его распознало, поэтому UTF-8 не требуется.
fn read(path: &Path) -> io::Result<Option<String>> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

impl Storage {
    pub fn new(dir: PathBuf) -> io::Result<Self> {
        fs::create_dir_all(&dir)?;
        Ok(Self { dir, lock: Mutex::new(()) })
    }

    /// id приходит со страницы и становится именем файла
    fn path(&self, id: &str, suffix: &str) -> io::Result<PathBuf> {
        if id.is_empty() || id.len() > 64 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
            return Err(io::Error::new(ErrorKind::InvalidInput, "bad aquarium id"));
        }
        Ok(self.dir.join(format!("{id}.aquarium{suffix}")))
    }

    fn active(&self) -> io::Result<Option<String>> {
        Ok(read(&self.dir.join(ACTIVE))?.map(|s| s.trim().to_owned()))
    }

    /// Без id – последний активный
    fn load(&self, id: Option<String>) -> io::Result<Loaded> {
        let _guard = self.lock.lock();
        let Some(id) = id.map_or_else(|| self.active(), |id| Ok(Some(id)))? else {
            return Ok(Loaded::default());
        };
        Ok(Loaded {
            text: read(&self.path(&id, "")?)?,
            previous: read(&self.path(&id, ".bak")?)?,
            id: Some(id),
        })
    }

    /// Библиотека. Файлы, которые не прочитались, тоже попадают в список: разбирает их страница
    fn list(&self) -> io::Result<Vec<Loaded>> {
        let _guard = self.lock.lock();
        let mut all = Vec::new();
        for entry in fs::read_dir(&self.dir)? {
            let name = entry?.file_name().to_string_lossy().into_owned();
            let Some(id) = name.strip_suffix(".aquarium") else { continue };
            let Ok(path) = self.path(id, "") else { continue };
            all.push(Loaded { id: Some(id.to_owned()), text: read(&path)?, previous: None });
        }
        Ok(all)
    }

    /// Удаляет аквариум с предыдущей копией. Открытый сейчас удалить нельзя.
    fn delete(&self, id: &str) -> io::Result<()> {
        let _guard = self.lock.lock();
        if self.active()?.as_deref() == Some(id) {
            return Err(io::Error::new(ErrorKind::PermissionDenied, "aquarium is active"));
        }
        for suffix in ["", ".bak"] {
            match fs::remove_file(self.path(id, suffix)?) {
                Err(error) if error.kind() != ErrorKind::NotFound => return Err(error),
                _ => {}
            }
        }
        Ok(())
    }

    fn save(&self, id: &str, text: &str, active: bool) -> io::Result<()> {
        let _guard = self.lock.lock();
        let path = self.path(id, "")?;
        let old = read(&path)?;
        if old.as_deref() != Some(text) {
            if let Some(old) = old {
                write_atomic(&self.path(id, ".bak")?, old.as_bytes())?;
            }
            write_atomic(&path, text.as_bytes())?;
        }
        if active && self.active()?.as_deref() != Some(id) {
            write_atomic(&self.dir.join(ACTIVE), id.as_bytes())?;
        }
        Ok(())
    }

    /// Откладывает файл в сторону: повреждённый – переносом, перед миграцией – копией.
    fn set_aside(&self, id: &str, label: &str, keep: bool) -> io::Result<()> {
        let _guard = self.lock.lock();
        let label: String = label.chars().filter(char::is_ascii_alphanumeric).collect();
        let time = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis());
        let from = self.path(id, "")?;
        let to = self.path(id, &format!(".{label}-{time}"))?;
        match if keep { fs::copy(&from, &to).map(|_| ()) } else { fs::rename(&from, &to) } {
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
            other => other,
        }
    }
}

fn explain(error: io::Error) -> String {
    error.to_string()
}

#[tauri::command]
pub fn load_aquarium(storage: State<Storage>, id: Option<String>) -> Result<Loaded, String> {
    storage.load(id).map_err(explain)
}

#[tauri::command]
pub fn list_aquariums(storage: State<Storage>) -> Result<Vec<Loaded>, String> {
    storage.list().map_err(explain)
}

#[tauri::command]
pub fn delete_aquarium(storage: State<Storage>, id: String) -> Result<(), String> {
    storage.delete(&id).map_err(explain)
}

/// Спрашивает, куда сохранить. false – пользователь передумал
#[tauri::command]
pub async fn export_aquarium(window: WebviewWindow, name: String, text: String) -> Result<bool, String> {
    let name: String = name.chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { '_' } else { c }).collect();
    let chosen = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter(strings::FILE_TYPE, &["aquarium"])
        .set_file_name(format!("{}.aquarium", name.trim()))
        .blocking_save_file();
    let Some(file) = chosen else { return Ok(false) };
    let path = file.into_path().map_err(|e| e.to_string())?;
    write_atomic(&path, text.as_bytes()).map_err(explain)?;
    Ok(true)
}

#[tauri::command]
pub fn save_aquarium(storage: State<Storage>, id: String, text: String, active: bool) -> Result<(), String> {
    storage.save(&id, &text, active).map_err(explain)
}

#[tauri::command]
pub fn set_aside_aquarium(storage: State<Storage>, id: String, label: String, keep: bool) -> Result<(), String> {
    storage.set_aside(&id, &label, keep).map_err(explain)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn storage(name: &str) -> Storage {
        let dir = std::env::temp_dir().join(format!("aquacode-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        Storage::new(dir).unwrap()
    }

    #[test]
    fn keeps_one_previous_copy() {
        let s = storage("previous");
        assert_eq!(s.load(None).unwrap(), Loaded::default());
        for text in ["one", "two", "three", "three"] {
            s.save("a-1", text, true).unwrap();
        }
        let loaded = s.load(None).unwrap();
        assert_eq!((loaded.text.as_deref(), loaded.previous.as_deref()), (Some("three"), Some("two")));
        fs::remove_dir_all(&s.dir).unwrap();
    }

    #[test]
    fn interrupted_write_keeps_saved_file() {
        let s = storage("interrupted");
        s.save("a", "good", true).unwrap();
        // Обрыв посреди записи: временный файл неполный, замены не было
        fs::write(s.dir.join("a.aquarium.tmp"), "go").unwrap();
        assert_eq!(s.load(None).unwrap().text.as_deref(), Some("good"));
        s.save("a", "better", true).unwrap();
        assert_eq!(s.load(None).unwrap().text.as_deref(), Some("better"));
        fs::remove_dir_all(&s.dir).unwrap();
    }

    #[test]
    fn damaged_file_is_not_deleted() {
        let s = storage("damaged");
        s.save("a", "broken", true).unwrap();
        s.set_aside("a", "damaged", false).unwrap();
        assert_eq!(s.load(None).unwrap().text, None);
        let kept = fs::read_dir(&s.dir).unwrap().filter_map(|e| e.ok()).find(|e| e.file_name().to_string_lossy().contains(".damaged-"));
        assert_eq!(fs::read_to_string(kept.unwrap().path()).unwrap(), "broken");
        fs::remove_dir_all(&s.dir).unwrap();
    }

    #[test]
    fn library_keeps_active_and_deletes_others() {
        let s = storage("library");
        s.save("a", "A", true).unwrap();
        s.save("b", "B", false).unwrap();
        s.save("b", "B2", false).unwrap();
        s.set_aside("a", "v0", true).unwrap();
        assert_eq!(s.load(None).unwrap().id.as_deref(), Some("a"));
        let mut ids: Vec<_> = s.list().unwrap().into_iter().filter_map(|l| l.id).collect();
        ids.sort();
        assert_eq!(ids, ["a", "b"]);
        assert!(s.delete("a").is_err());
        // Тот же текст, но теперь активный
        s.save("b", "B2", true).unwrap();
        assert_eq!(s.load(None).unwrap().text.as_deref(), Some("B2"));
        s.delete("a").unwrap();
        assert_eq!(s.list().unwrap().len(), 1);
        fs::remove_dir_all(&s.dir).unwrap();
    }

    #[test]
    fn rejects_foreign_paths() {
        let s = storage("paths");
        for id in ["", "..", "../x", "a/b", "a\\b", "C:x"] {
            assert!(s.save(id, "x", true).is_err(), "{id}");
        }
        fs::remove_dir_all(&s.dir).unwrap();
    }
}
