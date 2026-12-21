use std::backtrace::Backtrace;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_LOG_BYTES: usize = 128 * 1024;
static LOG_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn lock() -> std::sync::MutexGuard<'static, ()> {
    LOG_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

pub fn log_file_path(data_dir: &Path) -> PathBuf {
    data_dir.join("logs").join("diagnostics.log")
}

fn unix_timestamp_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Append a diagnostic entry (Rust panic or frontend JS error) to the local log file.
/// Automatically truncates older bytes if the file exceeds `MAX_LOG_BYTES`.
pub fn append_entry(data_dir: &Path, level: &str, source: &str, message: &str) {
    let _guard = lock();
    let path = log_file_path(data_dir);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }

    if let Ok(meta) = fs::metadata(&path) {
        if meta.len() as usize > MAX_LOG_BYTES {
            if let Ok(existing) = fs::read(&path) {
                let keep_from = existing.len().saturating_sub(MAX_LOG_BYTES / 2);
                let _ = fs::write(&path, &existing[keep_from..]);
            }
        }
    }

    let ts = unix_timestamp_secs();
    let line = format!("[ts={ts}] [{level}] [{source}] {message}\n");
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = file.write_all(line.as_bytes());
    }
}

/// Install a global Rust panic hook that persists panic details + backtrace into `diagnostics.log`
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

/// Build a copyable diagnostic report containing environment info + recent log lines.
pub fn read_report(data_dir: &Path, native_version: &str, web_version: &str) -> String {
    let _guard = lock();
    let path = log_file_path(data_dir);
    let header = format!(
        "=== BiliMusic Diagnostic Report ===\n\
         Native Version: v{native_version}\n\
         Web Version: v{web_version}\n\
         OS / Arch: {} / {}\n\
         Log File: {}\n\
         ===================================\n\n",
        std::env::consts::OS,
        std::env::consts::ARCH,
        path.display()
    );

    match fs::read_to_string(&path) {
        Ok(content) if !content.trim().is_empty() => format!("{header}{content}"),
        _ => format!("{header}(暂无崩溃或异常日志记录)"),
    }
}

pub fn clear_logs(data_dir: &Path) -> std::io::Result<()> {
    let _guard = lock();
    let path = log_file_path(data_dir);
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}
