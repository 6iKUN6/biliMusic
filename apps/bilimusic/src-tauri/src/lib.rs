mod diagnostics;

use bili_core::{
    clear_audio_cache, get_cache_stats, pull_backup_from_input, start_audio_proxy, AppVersionInfo,
    ArtistRecord, AudioProxy, AudioStreamInfo, BackupImportSummary, BiliClient, CacheStats,
    DanmakuItem, FavFolder, FavMediaItem, LanSyncManager, LanSyncSessionInfo, LocalBackupData,
    LocalDb, LyricsResponse, PlayHistoryItem, PlaylistRecord, QrCodeData, QrPollResult,
    SearchResultItem, SkipSegment, TrackRecord, TrackTrim, UpdateCheckResult, UserProfile,
    VideoInfo, WebUpdater,
};
use std::path::PathBuf;
#[cfg(desktop)]
use std::sync::Mutex;
#[cfg(desktop)]
use tauri::Emitter;
use tauri::{AppHandle, Manager, State};

#[cfg(desktop)]
struct DesktopUiState {
    mini_mode: Mutex<bool>,
    mini_always_on_top: Mutex<bool>,
    saved_size: Mutex<Option<tauri::LogicalSize<f64>>>,
    tray_now_playing: Mutex<Option<tauri::menu::MenuItem<tauri::Wry>>>,
    tray_play_pause: Mutex<Option<tauri::menu::MenuItem<tauri::Wry>>>,
    tray_mini_toggle: Mutex<Option<tauri::menu::MenuItem<tauri::Wry>>>,
}

#[cfg(desktop)]
impl DesktopUiState {
    fn new() -> Self {
        Self {
            mini_mode: Mutex::new(false),
            mini_always_on_top: Mutex::new(true),
            saved_size: Mutex::new(None),
            tray_now_playing: Mutex::new(None),
            tray_play_pause: Mutex::new(None),
            tray_mini_toggle: Mutex::new(None),
        }
    }
}

struct AppState {
    bili: BiliClient,
    db: LocalDb,
    proxy: AudioProxy,
    updater: WebUpdater,
    lan_sync: LanSyncManager,
    data_dir: PathBuf,
    cookie_path: PathBuf,
    cache_dir: PathBuf,
    #[cfg(desktop)]
    desktop_ui: DesktopUiState,
}

#[tauri::command]
fn get_proxy_port(state: State<'_, AppState>) -> u16 {
    state.proxy.port()
}

#[tauri::command]
async fn parse_video(input: String, state: State<'_, AppState>) -> Result<VideoInfo, String> {
    state
        .bili
        .get_video_info(&input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_videos(
    keyword: String,
    page: Option<u32>,
    order: Option<String>,
    music_only: Option<bool>,
    state: State<'_, AppState>,
) -> Result<Vec<SearchResultItem>, String> {
    let order_ref = order.as_deref();
    let mut items = state
        .bili
        .search_videos(
            &keyword,
            page.unwrap_or(1),
            order_ref,
            music_only.unwrap_or(false),
        )
        .await
        .map_err(|e| e.to_string())?;

    // Zero-network local preference & music-signal reranking for default relevance mode
    if matches!(order_ref, None | Some("totalrank")) && items.len() > 1 {
        let fav_mids: std::collections::HashSet<u64> = state
            .db
            .list_favorite_artists()
            .unwrap_or_default()
            .into_iter()
            .map(|a| a.mid)
            .collect();
        let playlist_authors: std::collections::HashSet<String> = state
            .db
            .list_playlists()
            .unwrap_or_default()
            .into_iter()
            .flat_map(|p| p.tracks.into_iter().map(|t| t.author.to_lowercase()))
            .collect();
        let history_authors: std::collections::HashSet<String> = state
            .db
            .list_play_history(60)
            .unwrap_or_default()
            .into_iter()
            .map(|h| h.track.author.to_lowercase())
            .collect();

        const MUSIC_HINTS: &[&str] = &[
            "mv", "官方", "完整版", "live", "纯音乐", "翻唱", "歌词", "hi-res", "无损", "现场",
            "ost", "主题曲", "片尾曲", "插曲", "钢琴", "吉他", "合集", "音频",
        ];

        let mut scored: Vec<(i32, usize, SearchResultItem)> = items
            .into_iter()
            .enumerate()
            .map(|(idx, item)| {
                let mut score: i32 = -(idx as i32) * 2;
                if item.author_mid > 0 && fav_mids.contains(&item.author_mid) {
                    score += 50;
                }
                let lower_author = item.author.to_lowercase();
                if playlist_authors.contains(&lower_author) {
                    score += 24;
                } else if history_authors.contains(&lower_author) {
                    score += 18;
                }
                let lower_title = item.title.to_lowercase();
                if MUSIC_HINTS.iter().any(|h| lower_title.contains(h)) {
                    score += 16;
                }
                if (90..=600).contains(&item.duration) {
                    score += 10;
                } else if item.duration > 0 && item.duration < 45 {
                    score -= 30;
                } else if item.duration > 3600 {
                    score -= 14;
                }
                (score, idx, item)
            })
            .collect();

        scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        items = scored.into_iter().map(|(_, _, item)| item).collect();
    }

    Ok(items)
}

#[tauri::command]
async fn get_fav_folders(mid: u64, state: State<'_, AppState>) -> Result<Vec<FavFolder>, String> {
    state
        .bili
        .get_fav_folders(mid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_fav_medias(
    media_id: u64,
    page: Option<u32>,
    state: State<'_, AppState>,
) -> Result<Vec<FavMediaItem>, String> {
    state
        .bili
        .get_fav_medias(media_id, page.unwrap_or(1))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn report_play_history(
    aid: u64,
    cid: u64,
    played_time: u64,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .bili
        .report_history(aid, cid, played_time)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_related_tracks(
    bvid: String,
    state: State<'_, AppState>,
) -> Result<Vec<TrackRecord>, String> {
    state
        .bili
        .get_related_tracks(&bvid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_daily_recommendations(
    page: Option<u32>,
    exclude_bvids: Option<Vec<String>>,
    state: State<'_, AppState>,
) -> Result<Vec<TrackRecord>, String> {
    let _ = page;
    let is_logged_in = std::fs::read_to_string(&state.cookie_path)
        .map(|s| s.contains("SESSDATA="))
        .unwrap_or(false);

    let history = state.db.list_play_history(40).unwrap_or_default();
    let playlists = state.db.list_playlists().unwrap_or_default();
    let fav_artists = state.db.list_favorite_artists().unwrap_or_default();

    let mut seed_bvids: Vec<String> = Vec::new();
    let mut seed_seen = std::collections::HashSet::new();
    for item in history.iter().take(24) {
        if seed_seen.insert(item.track.bvid.clone()) {
            seed_bvids.push(item.track.bvid.clone());
        }
    }
    for pl in &playlists {
        for t in pl.tracks.iter().rev().take(12) {
            if seed_seen.insert(t.bvid.clone()) {
                seed_bvids.push(t.bvid.clone());
            }
        }
    }

    let fav_mids: Vec<u64> = fav_artists.iter().map(|a| a.mid).collect();
    let mut fav_authors: Vec<String> = fav_artists.iter().map(|a| a.name.clone()).collect();
    for item in history.iter().take(15) {
        fav_authors.push(item.track.author.clone());
    }

    let excludes = exclude_bvids.unwrap_or_default();
    state
        .bili
        .get_personalized_recommendations(
            &seed_bvids,
            &fav_mids,
            &fav_authors,
            &excludes,
            is_logged_in,
        )
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_artist_info(mid: u64, state: State<'_, AppState>) -> Result<ArtistRecord, String> {
    state
        .bili
        .get_artist_info(mid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_artist_videos(
    mid: u64,
    page: Option<u32>,
    keyword: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<SearchResultItem>, String> {
    state
        .bili
        .get_artist_videos(mid, page.unwrap_or(1), keyword.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_skip_segments(
    bvid: String,
    cid: u64,
    state: State<'_, AppState>,
) -> Result<Vec<SkipSegment>, String> {
    Ok(state.bili.get_skip_segments(&bvid, cid).await)
}

#[tauri::command]
async fn get_danmaku(cid: u64, state: State<'_, AppState>) -> Result<Vec<DanmakuItem>, String> {
    Ok(state.bili.get_danmaku(cid).await)
}

#[tauri::command]
async fn get_lyrics(
    bvid: String,
    cid: u64,
    state: State<'_, AppState>,
) -> Result<LyricsResponse, String> {
    Ok(state.bili.get_lyrics(&bvid, cid).await)
}

#[tauri::command]
async fn get_search_suggestions(
    term: String,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    Ok(state.bili.get_search_suggestions(&term).await)
}

#[tauri::command]
async fn get_audio_meta(
    bvid: String,
    cid: u64,
    state: State<'_, AppState>,
) -> Result<AudioStreamInfo, String> {
    state
        .proxy
        .prepare_stream(&bvid, cid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn prefetch_audio(bvid: String, cid: u64, state: State<'_, AppState>) -> Result<(), String> {
    state.proxy.prefetch(bvid, cid);
    Ok(())
}

#[tauri::command]
fn get_audio_cache_stats(state: State<'_, AppState>) -> CacheStats {
    get_cache_stats(&state.cache_dir)
}

#[tauri::command]
fn clear_local_audio_cache(state: State<'_, AppState>) -> Result<(), String> {
    clear_audio_cache(&state.cache_dir).map_err(|e| e.to_string())
}

#[tauri::command]
async fn generate_login_qr(state: State<'_, AppState>) -> Result<QrCodeData, String> {
    state
        .bili
        .generate_qrcode()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn poll_login_qr(
    qrcode_key: String,
    state: State<'_, AppState>,
) -> Result<QrPollResult, String> {
    let res = state
        .bili
        .poll_qrcode(&qrcode_key)
        .await
        .map_err(|e| e.to_string())?;

    if res.logged_in {
        let cookie = state.bili.cookie_string().await;
        if let Some(parent) = state.cookie_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(&state.cookie_path, cookie);
    }

    Ok(res)
}

#[tauri::command]
async fn get_auth_user(state: State<'_, AppState>) -> Result<Option<UserProfile>, String> {
    state
        .bili
        .get_current_user()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn logout_account(state: State<'_, AppState>) -> Result<(), String> {
    state.bili.logout().await;
    let _ = std::fs::remove_file(&state.cookie_path);
    Ok(())
}

// --- Local SQLite Playlist & Settings Commands ---

#[tauri::command]
fn list_playlists(state: State<'_, AppState>) -> Result<Vec<PlaylistRecord>, String> {
    state.db.list_playlists().map_err(|e| e.to_string())
}

#[tauri::command]
fn create_playlist(
    name: String,
    description: Option<String>,
    state: State<'_, AppState>,
) -> Result<PlaylistRecord, String> {
    state
        .db
        .create_playlist(&name, description.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_playlist(playlist_id: String, state: State<'_, AppState>) -> Result<(), String> {
    state
        .db
        .delete_playlist(&playlist_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn rename_playlist(
    playlist_id: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .db
        .rename_playlist(&playlist_id, &name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn add_tracks_to_playlist(
    playlist_id: String,
    tracks: Vec<TrackRecord>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .db
        .add_tracks_to_playlist(&playlist_id, &tracks)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn add_track_to_playlist(
    playlist_id: String,
    track: TrackRecord,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .db
        .add_track_to_playlist(&playlist_id, &track)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_track_from_playlist(
    playlist_id: String,
    track_id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state
        .db
        .remove_track_from_playlist(&playlist_id, &track_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn get_setting(key: String, state: State<'_, AppState>) -> Result<Option<String>, String> {
    state.db.get_setting(&key).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_setting(key: String, value: String, state: State<'_, AppState>) -> Result<(), String> {
    state
        .db
        .set_setting(&key, &value)
        .map_err(|e| e.to_string())?;
    if key == "local_audio_cache" {
        state.proxy.set_cache_enabled(value != "false");
    }
    Ok(())
}

#[tauri::command]
fn get_track_trim(track_id: String, state: State<'_, AppState>) -> Result<Option<TrackTrim>, String> {
    state.db.get_track_trim(&track_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_track_trim(
    track_id: String,
    start_sec: Option<f64>,
    end_sec: Option<f64>,
    state: State<'_, AppState>,
) -> Result<TrackTrim, String> {
    state
        .db
        .set_track_trim(&track_id, start_sec, end_sec)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_track_trim(track_id: String, state: State<'_, AppState>) -> Result<(), String> {
    state
        .db
        .clear_track_trim(&track_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_favorite_artists(state: State<'_, AppState>) -> Result<Vec<ArtistRecord>, String> {
    state.db.list_favorite_artists().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_favorite_artist(artist: ArtistRecord, state: State<'_, AppState>) -> Result<(), String> {
    state
        .db
        .save_favorite_artist(&artist)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_favorite_artist(mid: u64, state: State<'_, AppState>) -> Result<(), String> {
    state
        .db
        .remove_favorite_artist(mid)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_search_history(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state.db.list_search_history().map_err(|e| e.to_string())
}

#[tauri::command]
fn add_search_history(keyword: String, state: State<'_, AppState>) -> Result<(), String> {
    state
        .db
        .add_search_history(&keyword)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_search_history(keyword: String, state: State<'_, AppState>) -> Result<(), String> {
    state
        .db
        .remove_search_history(&keyword)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_search_history(state: State<'_, AppState>) -> Result<(), String> {
    state.db.clear_search_history().map_err(|e| e.to_string())
}

#[tauri::command]
fn record_play_history(track: TrackRecord, state: State<'_, AppState>) -> Result<(), String> {
    state
        .db
        .record_play_history(&track)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_play_history(
    limit: Option<usize>,
    state: State<'_, AppState>,
) -> Result<Vec<PlayHistoryItem>, String> {
    state
        .db
        .list_play_history(limit.unwrap_or(100))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_play_history(track_id: String, state: State<'_, AppState>) -> Result<(), String> {
    state
        .db
        .remove_play_history(&track_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_play_history(state: State<'_, AppState>) -> Result<(), String> {
    state.db.clear_play_history().map_err(|e| e.to_string())
}

#[tauri::command]
fn export_local_backup(state: State<'_, AppState>) -> Result<String, String> {
    let data = state.db.export_backup().map_err(|e| e.to_string())?;
    serde_json::to_string_pretty(&data).map_err(|e| format!("序列化备份数据失败: {e}"))
}

#[tauri::command]
fn import_local_backup(
    json: String,
    state: State<'_, AppState>,
) -> Result<BackupImportSummary, String> {
    let backup: LocalBackupData =
        serde_json::from_str(json.trim()).map_err(|e| format!("备份 JSON 格式无效: {e}"))?;
    state.db.import_backup(&backup).map_err(|e| e.to_string())
}

#[tauri::command]
async fn start_lan_sync(state: State<'_, AppState>) -> Result<LanSyncSessionInfo, String> {
    let backup = state.db.export_backup().map_err(|e| e.to_string())?;
    state
        .lan_sync
        .start(&backup)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn stop_lan_sync(state: State<'_, AppState>) {
    state.lan_sync.stop();
}

#[tauri::command]
async fn pull_lan_sync(
    input: String,
    code: Option<String>,
    state: State<'_, AppState>,
) -> Result<BackupImportSummary, String> {
    let backup = pull_backup_from_input(&input, code.as_deref())
        .await
        .map_err(|e| e.to_string())?;
    state.db.import_backup(&backup).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let allowed = url.starts_with("https://www.bilibili.com/")
        || url.starts_with("https://passport.bilibili.com/")
        || url.starts_with("bilibili://")
        || url.starts_with("https://github.com/");
    if !allowed {
        return Err("Only bilibili.com and github.com URLs are allowed".to_string());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        return Err("use_mobile_bridge".to_string());
    }
    #[allow(unreachable_code)]
    Ok(())
}

fn current_platform_name() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "macos"
    }
    #[cfg(target_os = "windows")]
    {
        "windows"
    }
    #[cfg(target_os = "android")]
    {
        "android"
    }
    #[cfg(target_os = "ios")]
    {
        "ios"
    }
    #[cfg(not(any(
        target_os = "macos",
        target_os = "windows",
        target_os = "android",
        target_os = "ios"
    )))]
    {
        "linux"
    }
}

fn builtin_webview_url() -> &'static str {
    #[cfg(any(target_os = "windows", target_os = "android"))]
    {
        "http://tauri.localhost/"
    }
    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    {
        "tauri://localhost/"
    }
}

#[tauri::command]
fn get_app_version_info(state: State<'_, AppState>) -> AppVersionInfo {
    state.updater.get_version_info(current_platform_name())
}

#[tauri::command]
async fn check_for_update(state: State<'_, AppState>) -> Result<UpdateCheckResult, String> {
    state
        .updater
        .check_for_update()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn install_web_update(
    url: String,
    sha256: String,
    version: String,
    min_native_version: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let dir = state
        .updater
        .download_and_install_web_update(&url, &sha256, &version, &min_native_version)
        .await
        .map_err(|e| e.to_string())?;
    state.proxy.set_web_root(Some(dir)).await;
    Ok(())
}

#[tauri::command]
fn apply_web_update(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let ver = state
        .updater
        .resolve_active_web_root()
        .map(|(v, _)| v)
        .unwrap_or_else(|| state.updater.native_version().to_string());
    let target = format!("{}?_hot={}", state.proxy.local_web_url(), ver);
    let parsed = tauri::Url::parse(&target).map_err(|e| e.to_string())?;
    if let Some(win) = app.get_webview_window("main") {
        win.navigate(parsed).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn rollback_web_update(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state
        .updater
        .rollback_web_update()
        .map_err(|e| e.to_string())?;
    state.proxy.set_web_root(None).await;
    let parsed = tauri::Url::parse(builtin_webview_url()).map_err(|e| e.to_string())?;
    if let Some(win) = app.get_webview_window("main") {
        win.navigate(parsed).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn append_diagnostic_log(
    level: String,
    source: String,
    message: String,
    state: State<'_, AppState>,
) {
    diagnostics::append_entry(&state.data_dir, &level, &source, &message);
}

#[tauri::command]
fn get_diagnostic_report(state: State<'_, AppState>) -> String {
    let info = state.updater.get_version_info(current_platform_name());
    diagnostics::read_report(&state.data_dir, &info.native_version, &info.web_version)
}

#[tauri::command]
fn list_diagnostic_logs(state: State<'_, AppState>) -> Vec<diagnostics::DiagnosticEntry> {
    diagnostics::list_entries(&state.data_dir)
}

#[tauri::command]
fn clear_diagnostic_logs(state: State<'_, AppState>) -> Result<(), String> {
    diagnostics::clear_logs(&state.data_dir).map_err(|e| e.to_string())
}

#[cfg(desktop)]
fn apply_mini_mode_desktop(app: &AppHandle, enabled: bool) -> Result<bool, String> {
    let state = app.state::<AppState>();
    let ui = &state.desktop_ui;
    let mut is_mini = ui.mini_mode.lock().unwrap_or_else(|e| e.into_inner());

    let Some(win) = app.get_webview_window("main") else {
        return Ok(false);
    };

    if enabled && !*is_mini {
        let scale = win.scale_factor().unwrap_or(1.0);
        if let Ok(phys) = win.inner_size() {
            let logical = phys.to_logical::<f64>(scale);
            if logical.width >= 600.0 && logical.height >= 400.0 {
                *ui.saved_size.lock().unwrap_or_else(|e| e.into_inner()) = Some(logical);
            }
        }
        let always_on_top = *ui
            .mini_always_on_top
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let _ = win.unmaximize();
        let _ = win.set_decorations(false);
        let _ = win.set_min_size(Some(tauri::LogicalSize::new(320.0, 76.0)));
        let _ = win.set_size(tauri::LogicalSize::new(368.0, 86.0));
        let _ = win.set_resizable(false);
        let _ = win.set_always_on_top(always_on_top);
        let _ = win.show();
        let _ = win.set_focus();
        *is_mini = true;
    } else if !enabled && *is_mini {
        let restored = ui
            .saved_size
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .unwrap_or_else(|| tauri::LogicalSize::new(1120.0, 740.0));
        let _ = win.set_always_on_top(false);
        let _ = win.set_resizable(true);
        let _ = win.set_min_size(Some(tauri::LogicalSize::new(900.0, 620.0)));
        #[cfg(target_os = "macos")]
        let _ = win.set_decorations(true);
        let _ = win.set_size(restored);
        let _ = win.show();
        let _ = win.set_focus();
        *is_mini = false;
    }

    if let Some(item) = ui
        .tray_mini_toggle
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
    {
        let _ = item.set_text(if *is_mini {
            "恢复主窗口"
        } else {
            "迷你悬浮窗"
        });
    }

    let _ = app.emit("mini-mode-changed", *is_mini);
    Ok(*is_mini)
}

#[tauri::command]
fn set_mini_mode(enabled: bool, app: AppHandle) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        apply_mini_mode_desktop(&app, enabled)
    }
    #[cfg(not(desktop))]
    {
        let _ = (enabled, app);
        Ok(false)
    }
}

#[tauri::command]
fn set_mini_always_on_top(
    enabled: bool,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        let ui = &state.desktop_ui;
        *ui.mini_always_on_top
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = enabled;
        if *ui.mini_mode.lock().unwrap_or_else(|e| e.into_inner()) {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_always_on_top(enabled);
            }
        }
        Ok(enabled)
    }
    #[cfg(not(desktop))]
    {
        let _ = (enabled, app, state);
        Ok(false)
    }
}

#[tauri::command]
fn sync_tray_playback_state(
    title: Option<String>,
    author: Option<String>,
    is_playing: bool,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let ui = &state.desktop_ui;
        let display = match (title.as_deref(), author.as_deref()) {
            (Some(t), Some(a)) if !t.is_empty() && !a.is_empty() => format!("{t} - {a}"),
            (Some(t), _) if !t.is_empty() => t.to_string(),
            _ => String::new(),
        };
        let short_display: String = if display.chars().count() > 28 {
            format!("{}…", display.chars().take(28).collect::<String>())
        } else {
            display.clone()
        };

        if let Some(item) = ui
            .tray_now_playing
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
        {
            let label = if short_display.is_empty() {
                "未在播放".to_string()
            } else if is_playing {
                format!("正在播放：{short_display}")
            } else {
                format!("已暂停：{short_display}")
            };
            let _ = item.set_text(label);
        }

        if let Some(item) = ui
            .tray_play_pause
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
        {
            let _ = item.set_text(if is_playing { "暂停" } else { "播放" });
        }

        if let Some(tray) = app.tray_by_id("main-tray") {
            let tooltip = if short_display.is_empty() {
                "BiliMusic · 正在运行".to_string()
            } else if is_playing {
                format!("BiliMusic · 正在播放：{short_display}")
            } else {
                format!("BiliMusic · 已暂停：{short_display}")
            };
            let _ = tray.set_tooltip(Some(tooltip));
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = (title, author, is_playing, app, state);
    }
    Ok(())
}

fn resolve_data_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
}

#[cfg(desktop)]
fn setup_desktop_tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
    use tauri::tray::TrayIconBuilder;
    #[cfg(not(target_os = "macos"))]
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};

    let now_playing_item =
        MenuItem::with_id(app, "now_playing", "未在播放", false, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let play_pause_item =
        MenuItem::with_id(app, "play_pause", "播放 / 暂停", true, None::<&str>)?;
    let prev_item = MenuItem::with_id(app, "prev", "上一曲", true, None::<&str>)?;
    let next_item = MenuItem::with_id(app, "next", "下一曲", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let mini_item = MenuItem::with_id(app, "toggle_mini", "迷你悬浮窗", true, None::<&str>)?;
    let show_item = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
    let sep3 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "退出 BiliMusic", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &now_playing_item,
            &sep1,
            &play_pause_item,
            &prev_item,
            &next_item,
            &sep2,
            &mini_item,
            &show_item,
            &sep3,
            &quit_item,
        ],
    )?;

    {
        let state = app.state::<AppState>();
        *state
            .desktop_ui
            .tray_now_playing
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(now_playing_item);
        *state
            .desktop_ui
            .tray_play_pause
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(play_pause_item);
        *state
            .desktop_ui
            .tray_mini_toggle
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(mini_item);
    }

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .menu(&menu)
        .tooltip("BiliMusic · 正在运行")
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| match event.id.as_ref() {
            "play_pause" => {
                let _ = app.emit("tray-media-action", "toggle");
            }
            "prev" => {
                let _ = app.emit("tray-media-action", "prev");
            }
            "next" => {
                let _ = app.emit("tray-media-action", "next");
            }
            "toggle_mini" => {
                let current = {
                    let state = app.state::<AppState>();
                    let val = *state
                        .desktop_ui
                        .mini_mode
                        .lock()
                        .unwrap_or_else(|e| e.into_inner());
                    val
                };
                let _ = apply_mini_mode_desktop(app, !current);
            }
            "show" => {
                let is_mini = {
                    let state = app.state::<AppState>();
                    let val = *state
                        .desktop_ui
                        .mini_mode
                        .lock()
                        .unwrap_or_else(|e| e.into_inner());
                    val
                };
                if is_mini {
                    let _ = apply_mini_mode_desktop(app, false);
                } else if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            #[cfg(not(target_os = "macos"))]
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
            #[cfg(target_os = "macos")]
            let _ = (tray, event);
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let bili = BiliClient::new().expect("failed to init BiliClient");
            let data_dir = resolve_data_dir(app.handle());
            diagnostics::install_panic_hook(data_dir.clone(), env!("CARGO_PKG_VERSION"));
            let cookie_path = data_dir.join("session.cookie");
            let db_path = data_dir.join("bilimusic.db");
            let cache_dir = data_dir.join("audio_cache");

            let db = LocalDb::open(&db_path).expect("failed to open local SQLite db");

            if let Ok(saved_cookie) = std::fs::read_to_string(&cookie_path) {
                let trimmed = saved_cookie.trim().to_string();
                if !trimmed.is_empty() {
                    tauri::async_runtime::block_on(bili.set_cookie_string(trimmed));
                }
            } else {
                let _ = tauri::async_runtime::block_on(bili.ensure_guest_cookies());
            }

            let cache_enabled = db
                .get_setting("local_audio_cache")
                .ok()
                .flatten()
                .map(|v| v != "false")
                .unwrap_or(true);

            let proxy = tauri::async_runtime::block_on(start_audio_proxy(
                bili.clone(),
                cache_dir.clone(),
                cache_enabled,
            ))
            .expect("failed to start local audio proxy");

            let updater = WebUpdater::new(&data_dir, env!("CARGO_PKG_VERSION"))
                .expect("failed to init WebUpdater");

            #[cfg(not(debug_assertions))]
            if let Some((ver, active_dir)) = updater.resolve_active_web_root() {
                tauri::async_runtime::block_on(proxy.set_web_root(Some(active_dir)));
                let target = format!("{}?_hot={}", proxy.local_web_url(), ver);
                if let Ok(parsed) = tauri::Url::parse(&target) {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.navigate(parsed);
                    }
                }
            }

            app.manage(AppState {
                bili,
                db,
                proxy,
                updater,
                lan_sync: LanSyncManager::new(),
                data_dir,
                cookie_path,
                cache_dir,
                #[cfg(desktop)]
                desktop_ui: DesktopUiState::new(),
            });

            #[cfg(desktop)]
            {
                let _ = setup_desktop_tray(app);
                // Use frameless custom window controls on Windows/Linux; keep native Overlay traffic lights on macOS
                #[cfg(not(target_os = "macos"))]
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.set_decorations(false);
                }
            }

            Ok(())
        })
        .on_page_load(|webview, payload| {
            #[cfg(not(debug_assertions))]
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                let current_host = payload.url().host_str().unwrap_or_default();
                if current_host != "127.0.0.1" {
                    let state = webview.state::<AppState>();
                    if let Some((ver, active_dir)) = state.updater.resolve_active_web_root() {
                        tauri::async_runtime::block_on(state.proxy.set_web_root(Some(active_dir)));
                        let target = format!("{}?_hot={}", state.proxy.local_web_url(), ver);
                        if let Ok(parsed) = tauri::Url::parse(&target) {
                            let _ = webview.navigate(parsed);
                        }
                    }
                }
            }
            #[cfg(debug_assertions)]
            let _ = (webview, payload);
        })
        .on_window_event(|window, event| {
            #[cfg(desktop)]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // Hide to menu bar tray instead of quitting so music keeps playing
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_proxy_port,
            parse_video,
            search_videos,
            get_fav_folders,
            get_fav_medias,
            report_play_history,
            get_related_tracks,
            get_daily_recommendations,
            get_artist_info,
            get_artist_videos,
            get_skip_segments,
            get_danmaku,
            get_lyrics,
            get_search_suggestions,
            get_audio_meta,
            prefetch_audio,
            get_audio_cache_stats,
            clear_local_audio_cache,
            generate_login_qr,
            poll_login_qr,
            get_auth_user,
            logout_account,
            list_playlists,
            create_playlist,
            delete_playlist,
            rename_playlist,
            add_track_to_playlist,
            add_tracks_to_playlist,
            remove_track_from_playlist,
            get_setting,
            set_setting,
            get_track_trim,
            set_track_trim,
            clear_track_trim,
            list_favorite_artists,
            save_favorite_artist,
            remove_favorite_artist,
            list_search_history,
            add_search_history,
            remove_search_history,
            clear_search_history,
            record_play_history,
            list_play_history,
            remove_play_history,
            clear_play_history,
            export_local_backup,
            import_local_backup,
            start_lan_sync,
            stop_lan_sync,
            pull_lan_sync,
            open_external_url,
            get_app_version_info,
            check_for_update,
            install_web_update,
            apply_web_update,
            rollback_web_update,
            append_diagnostic_log,
            get_diagnostic_report,
            list_diagnostic_logs,
            clear_diagnostic_logs,
            set_mini_mode,
            set_mini_always_on_top,
            sync_tray_playback_state,
        ])
        .run(tauri::generate_context!())
        .expect("error while running BiliMusic desktop");
}
