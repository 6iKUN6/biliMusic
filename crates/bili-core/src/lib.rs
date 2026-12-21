pub mod client;
pub mod db;
pub mod error;
pub mod models;
pub mod proxy;
pub mod updater;
pub mod wbi;

pub use client::BiliClient;
pub use db::LocalDb;
pub use error::{BiliError, Result};
pub use models::{
    ArtistRecord, AudioStreamInfo, CacheStats, DanmakuItem, FavFolder, FavMediaItem, LyricLine,
    LyricsResponse, PlaylistRecord, QrCodeData, QrPollResult, SearchResultItem, SkipSegment,
    TrackRecord, TrackTrim, UserProfile, VideoInfo, VideoPage,
};
pub use proxy::{clear_audio_cache, get_cache_stats, start_audio_proxy, AudioProxy};
pub use updater::{AppVersionInfo, UpdateCheckResult, WebUpdater};
