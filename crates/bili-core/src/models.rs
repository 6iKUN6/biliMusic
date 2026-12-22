use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoPage {
    pub cid: u64,
    pub page: u32,
    pub part: String,
    pub duration: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoInfo {
    pub bvid: String,
    pub aid: u64,
    pub title: String,
    pub desc: String,
    pub cover: String,
    pub author: String,
    pub author_mid: u64,
    pub author_face: String,
    pub duration: u64,
    pub pages: Vec<VideoPage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResultItem {
    pub bvid: String,
    pub aid: u64,
    pub title: String,
    pub author: String,
    pub author_mid: u64,
    pub cover: String,
    pub duration: u64,
    pub play_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavFolder {
    pub id: u64,
    pub title: String,
    pub media_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavMediaItem {
    pub bvid: String,
    pub aid: u64,
    pub title: String,
    pub author: String,
    pub author_mid: u64,
    pub cover: String,
    pub duration: u64,
    pub page_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistRecord {
    pub mid: u64,
    pub name: String,
    pub face: String,
    pub sign: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackRecord {
    pub id: String,
    pub bvid: String,
    pub aid: Option<u64>,
    pub cid: u64,
    pub title: String,
    pub subtitle: Option<String>,
    pub author: String,
    pub author_mid: Option<u64>,
    pub cover: String,
    pub duration: u64,
    pub page: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistRecord {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub cover: Option<String>,
    pub tracks: Vec<TrackRecord>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioStreamInfo {
    pub stream_url: String,
    #[serde(default)]
    pub backup_urls: Vec<String>,
    pub quality_id: u64,
    pub quality_label: String,
    pub mime_type: String,
    pub bandwidth: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrCodeData {
    pub url: String,
    pub qrcode_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrPollResult {
    /// 0: success, 86101: waiting scan, 86090: scanned waiting confirm, 86038: expired
    pub code: i64,
    pub message: String,
    pub logged_in: bool,
    pub user: Option<UserProfile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub mid: u64,
    pub uname: String,
    pub face: String,
    pub vip_status: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkipSegment {
    pub start: f64,
    pub end: f64,
    pub category: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackTrim {
    pub track_id: String,
    pub start_sec: Option<f64>,
    pub end_sec: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DanmakuItem {
    pub time: f64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub file_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub from: f64,
    pub to: f64,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsResponse {
    pub lines: Vec<LyricLine>,
    pub source_label: String,
    pub is_ai: bool,
    pub requires_login: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayHistoryItem {
    #[serde(flatten)]
    pub track: TrackRecord,
    pub played_at: i64,
    pub play_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBackupData {
    pub version: u32,
    pub exported_at: i64,
    #[serde(default)]
    pub playlists: Vec<PlaylistRecord>,
    #[serde(default)]
    pub favorite_artists: Vec<ArtistRecord>,
    #[serde(default)]
    pub track_trims: Vec<TrackTrim>,
    #[serde(default)]
    pub play_history: Vec<PlayHistoryItem>,
    #[serde(default)]
    pub search_history: Vec<String>,
    #[serde(default)]
    pub settings: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupImportSummary {
    pub playlists_imported: usize,
    pub tracks_imported: usize,
    pub artists_imported: usize,
    pub history_imported: usize,
    pub trims_imported: usize,
    pub settings_imported: usize,
}

pub fn quality_label(id: u64) -> String {
    match id {
        30251 => "Hi-Res 无损".to_string(),
        30250 => "杜比全景声".to_string(),
        30280 => "192K 高品质".to_string(),
        30232 => "132K 标准".to_string(),
        30216 => "64K 流畅".to_string(),
        other => format!("Audio #{other}"),
    }
}
