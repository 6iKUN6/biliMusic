use thiserror::Error;

#[derive(Debug, Error)]
pub enum BiliError {
    #[error("Network request failed: {0}")]
    Network(#[from] reqwest::Error),

    #[error("Database error: {0}")]
    Db(#[from] rusqlite::Error),

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("Bilibili API returned error (code={code}): {message}")]
    Api { code: i64, message: String },

    #[error("Invalid input: {0}")]
    InvalidInput(String),

    #[error("Audio stream not found for bvid={bvid}, cid={cid}")]
    StreamNotFound { bvid: String, cid: u64 },

    #[error("Parse error: {0}")]
    Parse(String),

    #[error("{0}")]
    Sync(String),
}

pub type Result<T> = std::result::Result<T, BiliError>;
