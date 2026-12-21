use crate::client::{BiliClient, BILI_REFERER, DEFAULT_UA};
use crate::models::{AudioStreamInfo, CacheStats};
use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::RwLock;

#[derive(Clone)]
struct CachedStream {
    info: AudioStreamInfo,
    cached_at: Instant,
}

#[derive(Clone)]
struct ProxyState {
    client: BiliClient,
    cache_dir: PathBuf,
    cache_enabled: Arc<AtomicBool>,
    url_cache: Arc<RwLock<HashMap<(String, u64), CachedStream>>>,
    downloading: Arc<RwLock<HashSet<(String, u64)>>>,
    web_root: Arc<RwLock<Option<PathBuf>>>,
}

/// Handle to the running local HTTP audio proxy with shared direct-URL cache and prefetch support.
#[derive(Clone)]
pub struct AudioProxy {
    port: u16,
    runtime: tokio::runtime::Handle,
    state: ProxyState,
}

impl AudioProxy {
    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn set_cache_enabled(&self, enabled: bool) {
        self.state.cache_enabled.store(enabled, Ordering::Relaxed);
    }

    pub fn is_cache_enabled(&self) -> bool {
        self.state.cache_enabled.load(Ordering::Relaxed)
    }

    pub fn local_stream_url(&self, bvid: &str, cid: u64) -> String {
        format!(
            "http://127.0.0.1:{}/stream?bvid={}&cid={}",
            self.port, bvid, cid
        )
    }

    pub fn local_web_url(&self) -> String {
        format!("http://127.0.0.1:{}/", self.port)
    }

    pub async fn set_web_root(&self, root: Option<PathBuf>) {
        *self.state.web_root.write().await = root;
    }

    /// Prepare stream metadata for immediate playback:
    /// 1) If local cache is enabled and file exists on disk, returns in <1ms with zero network requests.
    /// 2) Otherwise resolves `playurl` once and stores it in the shared proxy `url_cache`
    ///    so the subsequent `/stream` request never repeats `playurl`.
    pub async fn prepare_stream(&self, bvid: &str, cid: u64) -> crate::error::Result<AudioStreamInfo> {
        if self.is_cache_enabled() {
            let local_path = cache_file_path(&self.state.cache_dir, bvid, cid);
            if local_path.exists() {
                return Ok(AudioStreamInfo {
                    stream_url: self.local_stream_url(bvid, cid),
                    backup_urls: Vec::new(),
                    quality_id: 0,
                    quality_label: "本地秒开".to_string(),
                    mime_type: "audio/mp4".to_string(),
                    bandwidth: 0,
                });
            }
        }

        let mut info = resolve_cached_stream(&self.state, bvid, cid, false).await?;
        info.stream_url = self.local_stream_url(bvid, cid);
        info.backup_urls.clear();
        Ok(info)
    }

    /// Background prefetch: warm up `url_cache` for the upcoming track so skipping feels instant.
    /// Uses the stored Tokio runtime handle so it is safe to call from any thread (including GUI threads).
    pub fn prefetch(&self, bvid: String, cid: u64) {
        let state = self.state.clone();
        self.runtime.spawn(async move {
            if state.cache_enabled.load(Ordering::Relaxed) {
                let local_path = cache_file_path(&state.cache_dir, &bvid, cid);
                if local_path.exists() {
                    return;
                }
            }
            let _ = resolve_cached_stream(&state, &bvid, cid, false).await;
        });
    }
}

#[derive(Deserialize)]
struct StreamQuery {
    bvid: String,
    cid: u64,
}

/// Start a local HTTP audio stream proxy on `127.0.0.1:<random_port>` with shared URL cache and disk caching.
pub async fn start_audio_proxy(
    client: BiliClient,
    cache_dir: PathBuf,
    cache_enabled: bool,
) -> std::io::Result<AudioProxy> {
    let _ = std::fs::create_dir_all(&cache_dir);
    let state = ProxyState {
        client,
        cache_dir,
        cache_enabled: Arc::new(AtomicBool::new(cache_enabled)),
        url_cache: Arc::new(RwLock::new(HashMap::new())),
        downloading: Arc::new(RwLock::new(HashSet::new())),
        web_root: Arc::new(RwLock::new(None)),
    };

    let app = Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/stream", get(handle_stream))
        .fallback(get(handle_web_asset))
        .with_state(state.clone());

    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();

    tokio::spawn(async move {
        if let Err(err) = axum::serve(listener, app).await {
            tracing::error!("Audio proxy server stopped: {err}");
        }
    });

    let runtime = tokio::runtime::Handle::current();
    Ok(AudioProxy {
        port,
        runtime,
        state,
    })
}

pub fn get_cache_stats(cache_dir: &Path) -> CacheStats {
    let mut file_count = 0usize;
    let mut total_bytes = 0u64;
    if let Ok(entries) = std::fs::read_dir(cache_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("m4s") {
                if let Ok(meta) = entry.metadata() {
                    file_count += 1;
                    total_bytes += meta.len();
                }
            }
        }
    }
    CacheStats {
        file_count,
        total_bytes,
    }
}

pub fn clear_audio_cache(cache_dir: &Path) -> std::io::Result<()> {
    if let Ok(entries) = std::fs::read_dir(cache_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if matches!(
                path.extension().and_then(|e| e.to_str()),
                Some("m4s") | Some("tmp")
            ) {
                let _ = std::fs::remove_file(path);
            }
        }
    }
    Ok(())
}

fn cache_file_path(cache_dir: &Path, bvid: &str, cid: u64) -> PathBuf {
    let safe_bvid: String = bvid
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();
    cache_dir.join(format!("{safe_bvid}_{cid}.m4s"))
}

async fn resolve_cached_stream(
    state: &ProxyState,
    bvid: &str,
    cid: u64,
    force_refresh: bool,
) -> crate::error::Result<AudioStreamInfo> {
    let key = (bvid.to_string(), cid);
    if !force_refresh {
        let guard = state.url_cache.read().await;
        if let Some(entry) = guard.get(&key) {
            if entry.cached_at.elapsed() < Duration::from_secs(1800) {
                return Ok(entry.info.clone());
            }
        }
    }

    let info = state.client.get_audio_stream(bvid, cid).await?;
    state.url_cache.write().await.insert(
        key,
        CachedStream {
            info: info.clone(),
            cached_at: Instant::now(),
        },
    );
    Ok(info)
}

async fn serve_local_file(path: &Path, range_header: Option<&str>) -> std::io::Result<Response> {
    let mut file = tokio::fs::File::open(path).await?;
    let total_len = file.metadata().await?.len();

    let (start, end, is_partial) = parse_byte_range(range_header, total_len);
    let chunk_len = end.saturating_sub(start) + 1;

    file.seek(std::io::SeekFrom::Start(start)).await?;
    let mut buf = vec![0u8; chunk_len as usize];
    file.read_exact(&mut buf).await?;

    let status = if is_partial {
        StatusCode::PARTIAL_CONTENT
    } else {
        StatusCode::OK
    };

    let mut headers = HeaderMap::new();
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".parse().unwrap());
    headers.insert(header::ACCEPT_RANGES, "bytes".parse().unwrap());
    headers.insert(header::CONTENT_TYPE, "audio/mp4".parse().unwrap());
    headers.insert(
        header::CONTENT_LENGTH,
        header::HeaderValue::from_str(&chunk_len.to_string()).unwrap(),
    );
    if is_partial {
        headers.insert(
            header::CONTENT_RANGE,
            header::HeaderValue::from_str(&format!("bytes {start}-{end}/{total_len}")).unwrap(),
        );
    }

    Ok((status, headers, Body::from(buf)).into_response())
}

fn parse_byte_range(range_header: Option<&str>, total_len: u64) -> (u64, u64, bool) {
    if total_len == 0 {
        return (0, 0, false);
    }
    let Some(raw) = range_header else {
        return (0, total_len - 1, false);
    };
    let Some(spec) = raw.strip_prefix("bytes=") else {
        return (0, total_len - 1, false);
    };
    let first = spec.split(',').next().unwrap_or(spec).trim();
    let mut parts = first.splitn(2, '-');
    let start_str = parts.next().unwrap_or("");
    let end_str = parts.next().unwrap_or("");

    let start = start_str.parse::<u64>().unwrap_or(0).min(total_len - 1);
    let end = if end_str.is_empty() {
        total_len - 1
    } else {
        end_str
            .parse::<u64>()
            .unwrap_or(total_len - 1)
            .min(total_len - 1)
    };

    if start > end {
        (0, total_len - 1, false)
    } else {
        (start, end, true)
    }
}

/// Delay background disk caching slightly (2s) so initial audio playback gets 100% bandwidth priority.
fn spawn_background_cache(state: ProxyState, bvid: String, cid: u64, stream_info: AudioStreamInfo) {
    let key = (bvid.clone(), cid);
    tokio::spawn(async move {
        {
            let mut guard = state.downloading.write().await;
            if guard.contains(&key) {
                return;
            }
            guard.insert(key.clone());
        }

        tokio::time::sleep(Duration::from_secs(2)).await;

        let target = cache_file_path(&state.cache_dir, &bvid, cid);
        if !target.exists() {
            let tmp = target.with_extension("tmp");
            if let Ok(resp) = fetch_with_backups(&state.client, &stream_info, None).await {
                if resp.status().is_success() {
                    if let Ok(bytes) = resp.bytes().await {
                        if let Ok(mut f) = tokio::fs::File::create(&tmp).await {
                            if f.write_all(&bytes).await.is_ok() {
                                let _ = f.flush().await;
                                let _ = tokio::fs::rename(&tmp, &target).await;
                            }
                        }
                    }
                }
            }
            let _ = tokio::fs::remove_file(&tmp).await;
        }

        state.downloading.write().await.remove(&key);
    });
}

async fn handle_stream(
    State(state): State<ProxyState>,
    Query(query): Query<StreamQuery>,
    req_headers: HeaderMap,
) -> Response {
    let range_header = req_headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    // 1. Serve immediately from local disk cache if enabled and available
    if state.cache_enabled.load(Ordering::Relaxed) {
        let local_path = cache_file_path(&state.cache_dir, &query.bvid, query.cid);
        if local_path.exists() {
            if let Ok(resp) = serve_local_file(&local_path, range_header.as_deref()).await {
                return resp;
            }
        }
    }

    // 2. Hit shared `url_cache` populated by `prepare_stream` / `prefetch` (no duplicate playurl!)
    let mut stream_info = match resolve_cached_stream(&state, &query.bvid, query.cid, false).await {
        Ok(info) => info,
        Err(err) => {
            return (
                StatusCode::BAD_GATEWAY,
                format!("Resolve stream failed: {err}"),
            )
                .into_response();
        }
    };

    let mut upstream = fetch_with_backups(&state.client, &stream_info, range_header.as_deref()).await;

    // If all URLs failed or expired, refresh playurl once and retry
    if upstream
        .as_ref()
        .map(|r| !r.status().is_success())
        .unwrap_or(true)
    {
        if let Ok(fresh) = resolve_cached_stream(&state, &query.bvid, query.cid, true).await {
            stream_info = fresh;
            upstream =
                fetch_with_backups(&state.client, &stream_info, range_header.as_deref()).await;
        }
    }

    let resp = match upstream {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            return (
                StatusCode::BAD_GATEWAY,
                format!("Upstream returned HTTP {}", r.status()),
            )
                .into_response();
        }
        Err(err) => {
            return (
                StatusCode::BAD_GATEWAY,
                format!("Upstream fetch failed: {err}"),
            )
                .into_response();
        }
    };

    if state.cache_enabled.load(Ordering::Relaxed) {
        spawn_background_cache(state.clone(), query.bvid.clone(), query.cid, stream_info.clone());
    }

    let status = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::OK);
    let mut out_headers = HeaderMap::new();

    out_headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*".parse().unwrap());
    out_headers.insert(header::ACCEPT_RANGES, "bytes".parse().unwrap());
    let normalized_mime = if stream_info.mime_type.starts_with("audio/") {
        stream_info.mime_type.as_str()
    } else {
        "audio/mp4"
    };
    if let Ok(ct) = header::HeaderValue::from_str(normalized_mime) {
        out_headers.insert(header::CONTENT_TYPE, ct);
    }

    for name in [header::CONTENT_LENGTH, header::CONTENT_RANGE] {
        if let Some(val) = resp.headers().get(&name) {
            if let Ok(parsed) = header::HeaderValue::from_bytes(val.as_bytes()) {
                out_headers.insert(name, parsed);
            }
        }
    }

    let body = Body::from_stream(resp.bytes_stream());
    (status, out_headers, body).into_response()
}

async fn fetch_with_backups(
    client: &BiliClient,
    info: &AudioStreamInfo,
    range: Option<&str>,
) -> reqwest::Result<reqwest::Response> {
    let mut last = fetch_upstream(client, &info.stream_url, range).await;
    if last.as_ref().map(|r| r.status().is_success()).unwrap_or(false) {
        return last;
    }

    for backup in &info.backup_urls {
        let attempt = fetch_upstream(client, backup, range).await;
        if attempt
            .as_ref()
            .map(|r| r.status().is_success())
            .unwrap_or(false)
        {
            return attempt;
        }
        last = attempt;
    }

    last
}

async fn fetch_upstream(
    client: &BiliClient,
    url: &str,
    range: Option<&str>,
) -> reqwest::Result<reqwest::Response> {
    let mut req = client
        .stream_http()
        .get(url)
        .header(reqwest::header::REFERER, BILI_REFERER)
        .header(reqwest::header::USER_AGENT, DEFAULT_UA);

    if let Some(r) = range {
        req = req.header(reqwest::header::RANGE, r);
    }

    let cookie = client.cookie_string().await;
    if !cookie.is_empty() {
        req = req.header(reqwest::header::COOKIE, cookie);
    }

    req.send().await
}

async fn handle_web_asset(State(state): State<ProxyState>, uri: Uri) -> Response {
    let Some(root) = state.web_root.read().await.clone() else {
        return (StatusCode::NOT_FOUND, "No active hot-updated web bundle").into_response();
    };

    let raw_path = uri.path().trim_start_matches('/');
    let rel_path = if raw_path.is_empty() {
        "index.html"
    } else {
        raw_path
    };

    let Ok(canonical_root) = std::fs::canonicalize(&root) else {
        return (StatusCode::NOT_FOUND, "Web bundle root missing").into_response();
    };

    let candidate = canonical_root.join(rel_path);
    let resolved = match std::fs::canonicalize(&candidate) {
        Ok(p) if p.starts_with(&canonical_root) && p.is_file() => p,
        _ => {
            let index = canonical_root.join("index.html");
            if index.is_file() {
                index
            } else {
                return (StatusCode::NOT_FOUND, "Asset not found").into_response();
            }
        }
    };

    let Ok(bytes) = tokio::fs::read(&resolved).await else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Failed to read web asset").into_response();
    };

    let mime = guess_mime_type(&resolved);
    let cache_control = if resolved.file_name().and_then(|n| n.to_str()) == Some("index.html") {
        "no-cache, no-store, must-revalidate"
    } else {
        "public, max-age=31536000, immutable"
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, cache_control)
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn guess_mime_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") | Some("htm") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        Some("wasm") => "application/wasm",
        _ => "application/octet-stream",
    }
}
