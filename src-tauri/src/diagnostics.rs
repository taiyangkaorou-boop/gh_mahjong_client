use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

const MAX_BYTES: u64 = 1024 * 1024;

#[derive(Clone)]
pub struct LogStore {
    directory: PathBuf,
    lock: Arc<Mutex<()>>,
}

impl LogStore {
    pub fn new(directory: PathBuf) -> Self {
        Self { directory, lock: Arc::new(Mutex::new(())) }
    }

    fn append(&self, line: &str, limit: u64) -> io::Result<()> {
        if line.len() > 2048 || line.contains(['\r', '\n']) {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "invalid log record"));
        }
        let _guard = self.lock.lock().map_err(|_| io::Error::other("log lock"))?;
        fs::create_dir_all(&self.directory)?;
        let file = self.directory.join("client.jsonl");
        if fs::metadata(&file).is_ok_and(|m| m.len() + line.len() as u64 + 1 > limit) {
            fs::rename(&file, self.directory.join("client.previous.jsonl"))?;
        }
        writeln!(OpenOptions::new().create(true).append(true).open(file)?, "{line}")
    }

    fn read(&self) -> io::Result<String> {
        let _guard = self.lock.lock().map_err(|_| io::Error::other("log lock"))?;
        let mut all = String::new();
        for name in ["client.previous.jsonl", "client.jsonl"] {
            match fs::read_to_string(self.directory.join(name)) {
                Ok(data) => all.push_str(&data),
                Err(e) if e.kind() == io::ErrorKind::NotFound => (),
                Err(e) => return Err(e),
            }
        }
        Ok(all)
    }

    pub fn install_panic_hook(&self) {
        let store = self.clone();
        let previous = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            let time = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
            let line = serde_json::json!({"time_ms":time,"level":"fatal","event":"native.panic",
                "line":info.location().map(|l| l.line())});
            let _ = store.append(&line.to_string(), MAX_BYTES);
            previous(info);
        }));
    }
}

#[tauri::command]
pub fn append_log(store: State<'_, LogStore>, line: String) -> Result<(), String> {
    store.append(&line, MAX_BYTES).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn read_log(store: State<'_, LogStore>) -> Result<String, String> {
    store.read().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rotates_in_order_and_rejects_multiline_records() {
        let dir = std::env::temp_dir().join(format!("gbmj-log-test-{}", std::process::id()));
        let store = LogStore::new(dir.clone());
        assert_eq!(store.read().unwrap(), "");
        for line in ["aaa","bbb","ccc","ddd","eee"] { store.append(line, 8).unwrap(); }
        assert_eq!(store.read().unwrap(), "ccc\nddd\neee\n");
        assert!(store.append("a\nb", 8).is_err());
        fs::remove_file(dir.join("client.jsonl")).unwrap();
        fs::remove_file(dir.join("client.previous.jsonl")).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
