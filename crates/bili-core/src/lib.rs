pub mod client;
pub mod db;
pub mod error;
pub mod lan_sync;
pub mod models;
pub mod proxy;
pub mod updater;
pub mod wbi;

pub use client::BiliClient;
pub use db::LocalDb;
pub use error::{BiliError, Result};
pub use lan_sync::{
    discover_and_pull_by_code, pull_backup_from_input, LanSyncManager, LanSyncSessionInfo,
};
pub use models::{
    ArtistRecord, AudioStreamInfo, BackupImportSummary, CacheStats, DanmakuItem, FavFolder,
    FavMediaItem, LocalBackupData, LyricLine, LyricsResponse, PlayHistoryItem, PlaylistRecord,
    QrCodeData, QrPollResult, SearchResultItem, SkipSegment, TrackRecord, TrackTrim, UserProfile,
    VideoInfo, VideoPage,
};
pub use proxy::{clear_audio_cache, get_cache_stats, start_audio_proxy, AudioProxy};
pub use updater::{AppVersionInfo, UpdateCheckResult, WebUpdater};
