use serde::{Deserialize, Serialize};
use std::backtrace::Backtrace;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_ENTRIES: usize = 100;
static LOG_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticEntry {
    pub id: String,
    pub timestamp: u64,
    pub level: String,
    pub source: String,
    pub message: String,
    pub native_version: String,
    pub os: String,
    pub arch: String,
}

fn lock() -> std::sync::MutexGuard<'static, ()> {
    LOG_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

pub fn log_file_path(data_dir: &Path) -> PathBuf {
    data_dir.join("logs").join("diagnostics.jsonl")
}

fn legacy_log_file_path(data_dir: &Path) -> PathBuf {
    data_dir.join("logs").join("diagnostics.log")
}

fn unix_timestamp_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Append a structured diagnostic entry to `diagnostics.jsonl`, keeping at most `MAX_ENTRIES` records.
pub fn append_entry(data_dir: &Path, level: &str, source: &str, message: &str) {
    let _guard = lock();
    let path = log_file_path(data_dir);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }

    let ts = unix_timestamp_ms();
    let entry = DiagnosticEntry {
        id: format!("{ts}-{}", source.len()),
        timestamp: ts,
        level: level.to_string(),
        source: source.to_string(),
        message: message.to_string(),
        native_version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    };

    let Ok(serialized) = serde_json::to_string(&entry) else {
        return;
    };

    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(file, "{serialized}");
    }

    // Rotate if exceeding MAX_ENTRIES so logs never grow unbounded
    if let Ok(raw) = fs::read_to_string(&path) {
        let lines: Vec<&str> = raw.lines().filter(|l| !l.trim().is_empty()).collect();
        if lines.len() > MAX_ENTRIES {
            let trimmed = lines[lines.len() - MAX_ENTRIES..].join("\n") + "\n";
            let _ = fs::write(&path, trimmed);
        }
    }
}

/// Return structured diagnostic entries, newest first.
pub fn list_entries(data_dir: &Path) -> Vec<DiagnosticEntry> {
    let _guard = lock();
    let path = log_file_path(data_dir);
    let Ok(raw) = fs::read_to_string(&path) else {
        return Vec::new();
    };

    let mut entries: Vec<DiagnosticEntry> = raw
        .lines()
        .filter_map(|line| serde_json::from_str::<DiagnosticEntry>(line).ok())
        .collect();
    entries.reverse();
    entries
}

/// Install a global Rust panic hook that persists panic details + backtrace into `diagnostics.jsonl`
/// before delegating to the default hook.
pub fn install_panic_hook(data_dir: PathBuf, native_version: &'static str) {
    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "unknown".to_string());

        let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "non-string panic payload".to_string()
        };

        let bt = Backtrace::force_capture();
        let entry = format!(
            "RUST PANIC (v{native_version}, {}/{}) at {location}: {payload}\nBacktrace:\n{bt}",
            std::env::consts::OS,
            std::env::consts::ARCH
        );
        append_entry(&data_dir, "FATAL", "rust-panic", &entry);
        prev_hook(info);
    }));
}

/// Build a copyable diagnostic report containing environment info + recent entries.
pub fn read_report(data_dir: &Path, native_version: &str, web_version: &str) -> String {
    let entries = list_entries(data_dir);
    let header = format!(
        "=== BiliMusic Diagnostic Report ===\n\
         Native Version: v{native_version}\n\
         Web Version: v{web_version}\n\
         OS / Arch: {} / {}\n\
         Entries: {}\n\
         ===================================\n\n",
        std::env::consts::OS,
        std::env::consts::ARCH,
        entries.len(),
    );

    if entries.is_empty() {
        return format!("{header}(暂无崩溃或异常日志记录)");
    }

    let body = entries
        .iter()
        .map(|e| format!("[ts={}] [{}] [{}] {}", e.timestamp, e.level, e.source, e.message))
        .collect::<Vec<_>>()
        .join("\n");
    format!("{header}{body}")
}

pub fn clear_logs(data_dir: &Path) -> std::io::Result<()> {
    let _guard = lock();
    for path in [log_file_path(data_dir), legacy_log_file_path(data_dir)] {
        if path.exists() {
            fs::remove_file(path)?;
        }
    }
    Ok(())
}
