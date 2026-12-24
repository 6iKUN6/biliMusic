use crate::error::{BiliError, Result};
use crate::models::{
    quality_label, ArtistRecord, AudioStreamInfo, DanmakuItem, FavFolder, FavMediaItem, LyricLine,
    LyricsResponse, QrCodeData, QrPollResult, SearchResultItem, SkipSegment, TrackRecord,
    UserProfile, VideoInfo, VideoPage,
};
use crate::wbi;
use flate2::read::DeflateDecoder;
use regex::Regex;
use reqwest::header::{HeaderMap, HeaderValue, COOKIE, REFERER, USER_AGENT};
use serde_json::Value;
use std::io::Read;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{Mutex, RwLock};

pub const DEFAULT_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
pub const BILI_REFERER: &str = "https://www.bilibili.com/";

#[derive(Debug, Clone)]
struct WbiKeys {
    img_key: String,
    sub_key: String,
    fetched_at: Instant,
}

#[derive(Clone)]
pub struct BiliClient {
    http: reqwest::Client,
    /// Dedicated HTTP client for long-lived audio streaming (no total request timeout)
    stream_http: reqwest::Client,
    wbi_keys: Arc<RwLock<Option<WbiKeys>>>,
    cookie_header: Arc<RwLock<String>>,
    /// Client-side rate limiter to prevent rapid burst requests from triggering Bilibili 412 risk control
    last_api_req: Arc<Mutex<Instant>>,
}

impl BiliClient {
    pub fn new() -> Result<Self> {
        let mut headers = HeaderMap::new();
        headers.insert(USER_AGENT, HeaderValue::from_static(DEFAULT_UA));
        headers.insert(REFERER, HeaderValue::from_static(BILI_REFERER));

        let http = reqwest::Client::builder()
            .default_headers(headers.clone())
            .cookie_store(true)
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(20))
            .build()?;

        let stream_http = reqwest::Client::builder()
            .default_headers(headers)
            .cookie_store(true)
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(45))
            .build()?;

        Ok(Self {
            http,
            stream_http,
            wbi_keys: Arc::new(RwLock::new(None)),
            cookie_header: Arc::new(RwLock::new(String::new())),
            last_api_req: Arc::new(Mutex::new(Instant::now() - Duration::from_secs(1))),
        })
    }

    async fn throttle_api(&self) {
        const MIN_INTERVAL: Duration = Duration::from_millis(120);
        let mut last = self.last_api_req.lock().await;
        let elapsed = last.elapsed();
        if elapsed < MIN_INTERVAL {
            tokio::time::sleep(MIN_INTERVAL - elapsed).await;
        }
        *last = Instant::now();
    }

    pub fn http(&self) -> &reqwest::Client {
        &self.http
    }

    pub fn stream_http(&self) -> &reqwest::Client {
        &self.stream_http
    }

    pub async fn cookie_string(&self) -> String {
        self.cookie_header.read().await.clone()
    }

    pub async fn set_cookie_string(&self, cookie: String) {
        *self.cookie_header.write().await = cookie;
        *self.wbi_keys.write().await = None;
    }

    pub async fn logout(&self) {
        *self.cookie_header.write().await = String::new();
        *self.wbi_keys.write().await = None;
        let _ = self.ensure_guest_cookies().await;
    }

    /// Initialize guest `b_nut` + `buvid3/buvid4` cookies (via bilibili.com + finger/spi)
    /// to pass WBI risk-control checks (-352) even in guest mode.
    pub async fn ensure_guest_cookies(&self) -> Result<()> {
        let current = self.cookie_header.read().await.clone();
        if current.contains("buvid3=") && current.contains("b_nut=") {
            return Ok(());
        }

        let mut parts: Vec<String> = Vec::new();
        if !current.is_empty() {
            parts.push(current.clone());
        }

        // 1. Touch homepage to collect official `b_nut` & `buvid3` Set-Cookie headers
        if let Ok(home_resp) = self.http.get("https://www.bilibili.com/").send().await {
            for val in home_resp.headers().get_all(reqwest::header::SET_COOKIE) {
                if let Ok(s) = val.to_str() {
                    if let Some(kv) = s.split(';').next() {
                        let kv = kv.trim();
                        if !kv.is_empty() && !parts.iter().any(|p| p.contains(kv)) {
                            parts.push(kv.to_string());
                        }
                    }
                }
            }
        }

        // 2. Supplement buvid3/buvid4 from finger/spi if still absent
        let joined_so_far = parts.join("; ");
        if !joined_so_far.contains("buvid3=") || !joined_so_far.contains("buvid4=") {
            if let Ok(resp) = self
                .http
                .get("https://api.bilibili.com/x/frontend/finger/spi")
                .send()
                .await
            {
                if let Ok(json) = resp.json::<Value>().await {
                    if let Some(data) = json.get("data") {
                        let b3 = data.get("b_3").and_then(|v| v.as_str()).unwrap_or_default();
                        let b4 = data.get("b_4").and_then(|v| v.as_str()).unwrap_or_default();
                        if !b3.is_empty() && !joined_so_far.contains("buvid3=") {
                            parts.push(format!("buvid3={b3}"));
                        }
                        if !b4.is_empty() && !joined_so_far.contains("buvid4=") {
                            parts.push(format!("buvid4={b4}"));
                        }
                    }
                }
            }
        }

        if !parts.is_empty() {
            *self.cookie_header.write().await = parts.join("; ");
        }
        Ok(())
    }

    async fn get_json(&self, url: &str) -> Result<Value> {
        self.get_json_with_headers(url, None, None).await
    }

    async fn get_json_with_headers(
        &self,
        url: &str,
        referer: Option<&str>,
        origin: Option<&str>,
    ) -> Result<Value> {
        self.throttle_api().await;
        let mut req = self.http.get(url);
        if let Some(r) = referer {
            req = req.header(REFERER, r);
        }
        if let Some(o) = origin {
            req = req.header(reqwest::header::ORIGIN, o);
        }
        let cookie = self.cookie_header.read().await.clone();
        if !cookie.is_empty() {
            req = req.header(COOKIE, cookie);
        }
        let json: Value = req.send().await?.json().await?;
        Ok(json)
    }

    async fn get_wbi_keys(&self) -> Result<(String, String)> {
        {
            let guard = self.wbi_keys.read().await;
            if let Some(keys) = guard.as_ref() {
                if keys.fetched_at.elapsed() < Duration::from_secs(3600) {
                    return Ok((keys.img_key.clone(), keys.sub_key.clone()));
                }
            }
        }

        let resp = self
            .get_json("https://api.bilibili.com/x/web-interface/nav")
            .await?;

        let wbi_img = resp
            .get("data")
            .and_then(|d| d.get("wbi_img"))
            .ok_or_else(|| BiliError::Parse("Missing data.wbi_img from nav API".into()))?;

        let img_url = wbi_img
            .get("img_url")
            .and_then(|v| v.as_str())
            .ok_or_else(|| BiliError::Parse("Missing wbi_img.img_url".into()))?;
        let sub_url = wbi_img
            .get("sub_url")
            .and_then(|v| v.as_str())
            .ok_or_else(|| BiliError::Parse("Missing wbi_img.sub_url".into()))?;

        let img_key = wbi::extract_key_from_url(img_url);
        let sub_key = wbi::extract_key_from_url(sub_url);

        *self.wbi_keys.write().await = Some(WbiKeys {
            img_key: img_key.clone(),
            sub_key: sub_key.clone(),
            fetched_at: Instant::now(),
        });

        Ok((img_key, sub_key))
    }

    pub fn extract_bvid(input: &str) -> Result<String> {
        let re = Regex::new(r"BV[0-9A-Za-z]{10}").expect("valid regex");
        re.find(input.trim())
            .map(|m| m.as_str().to_string())
            .ok_or_else(|| BiliError::InvalidInput(format!("未找到有效的 BV 号: {input}")))
    }

    /// Fetch video metadata and all pages (分P) by BV ID or URL.
    pub async fn get_video_info(&self, input: &str) -> Result<VideoInfo> {
        let _ = self.ensure_guest_cookies().await;
        let bvid = Self::extract_bvid(input)?;
        let url = format!("https://api.bilibili.com/x/web-interface/view?bvid={bvid}");
        let resp = self.get_json(&url).await?;

        let code = resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        if code != 0 {
            let message = resp
                .get("message")
                .and_then(|v| v.as_str())
                .unwrap_or("Unknown error")
                .to_string();
            return Err(BiliError::Api { code, message });
        }

        let data = resp
            .get("data")
            .ok_or_else(|| BiliError::Parse("Missing video data".into()))?;

        let mut pages = Vec::new();
        if let Some(arr) = data.get("pages").and_then(|v| v.as_array()) {
            for p in arr {
                pages.push(VideoPage {
                    cid: p.get("cid").and_then(|v| v.as_u64()).unwrap_or(0),
                    page: p.get("page").and_then(|v| v.as_u64()).unwrap_or(1) as u32,
                    part: p
                        .get("part")
                        .and_then(|v| v.as_str())
                        .unwrap_or("P1")
                        .to_string(),
                    duration: p.get("duration").and_then(|v| v.as_u64()).unwrap_or(0),
                });
            }
        }

        let pic = data
            .get("pic")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .replace("http://", "https://");

        let owner = data.get("owner");
        let face = owner
            .and_then(|o| o.get("face"))
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .replace("http://", "https://");

        Ok(VideoInfo {
            bvid: data
                .get("bvid")
                .and_then(|v| v.as_str())
                .unwrap_or(&bvid)
                .to_string(),
            aid: data.get("aid").and_then(|v| v.as_u64()).unwrap_or(0),
            title: data
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("Untitled")
                .to_string(),
            desc: data
                .get("desc")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string(),
            cover: pic,
            author: owner
                .and_then(|o| o.get("name"))
                .and_then(|v| v.as_str())
                .unwrap_or("Unknown UP")
                .to_string(),
            author_mid: owner
                .and_then(|o| o.get("mid"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0),
            author_face: face,
            duration: data.get("duration").and_then(|v| v.as_u64()).unwrap_or(0),
            pages,
        })
    }

    /// Resolve highest-quality DASH audio stream URL for (bvid, cid).
    pub async fn get_audio_stream(&self, bvid: &str, cid: u64) -> Result<AudioStreamInfo> {
        let _ = self.ensure_guest_cookies().await;
        let (img_key, sub_key) = self.get_wbi_keys().await?;

        let query = wbi::sign_params(
            &[
                ("bvid", bvid.to_string()),
                ("cid", cid.to_string()),
                ("fnval", "4048".to_string()),
                ("fnver", "0".to_string()),
                ("fourk", "1".to_string()),
            ],
            &img_key,
            &sub_key,
            None,
        );

        let url = format!("https://api.bilibili.com/x/player/wbi/playurl?{query}");
        let resp = self.get_json(&url).await?;

        let code = resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        if code != 0 {
            let message = resp
                .get("message")
                .and_then(|v| v.as_str())
                .unwrap_or("Failed to fetch playurl")
                .to_string();
            return Err(BiliError::Api { code, message });
        }

        let data = resp
            .get("data")
            .ok_or_else(|| BiliError::StreamNotFound {
                bvid: bvid.to_string(),
                cid,
            })?;

        let mut candidates: Vec<AudioStreamInfo> = Vec::new();

        // Standard DASH audio tracks (e.g., 30280 = 192K, 30232 = 132K, 30216 = 64K)
        if let Some(audios) = data
            .get("dash")
            .and_then(|d| d.get("audio"))
            .and_then(|v| v.as_array())
        {
            for item in audios {
                let mut urls: Vec<String> = Vec::new();
                if let Some(base) = item
                    .get("baseUrl")
                    .or_else(|| item.get("base_url"))
                    .and_then(|v| v.as_str())
                {
                    urls.push(base.to_string());
                }
                if let Some(backups) = item
                    .get("backupUrl")
                    .or_else(|| item.get("backup_url"))
                    .and_then(|v| v.as_array())
                {
                    for b in backups {
                        if let Some(s) = b.as_str() {
                            if !urls.iter().any(|u| u == s) {
                                urls.push(s.to_string());
                            }
                        }
                    }
                }

                if urls.is_empty() {
                    continue;
                }

                // Prefer official upos CDN over flaky PCDN (mcdn/szbdyd) nodes
                urls.sort_by_key(|u| {
                    if u.contains("mcdn.bilivideo") || u.contains("szbdyd.com") {
                        1
                    } else {
                        0
                    }
                });

                let primary = urls.remove(0);
                let id = item.get("id").and_then(|v| v.as_u64()).unwrap_or(0);
                let bandwidth = item.get("bandwidth").and_then(|v| v.as_u64()).unwrap_or(0);
                let mime_type = item
                    .get("mimeType")
                    .or_else(|| item.get("mime_type"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("audio/mp4")
                    .to_string();

                candidates.push(AudioStreamInfo {
                    stream_url: primary,
                    backup_urls: urls,
                    quality_id: id,
                    quality_label: quality_label(id),
                    mime_type,
                    bandwidth,
                });
            }
        }

        // Prefer highest bandwidth standard AAC/MP4 stream (broadest WKWebView compatibility)
        candidates.sort_by(|a, b| b.bandwidth.cmp(&a.bandwidth));

        if let Some(best) = candidates.into_iter().next() {
            return Ok(best);
        }

        // Fallback for rare legacy non-DASH videos (`durl`)
        if let Some(durl) = data
            .get("durl")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
        {
            if let Some(u) = durl.get("url").and_then(|v| v.as_str()) {
                return Ok(AudioStreamInfo {
                    stream_url: u.to_string(),
                    backup_urls: Vec::new(),
                    quality_id: 0,
                    quality_label: "标准音频".to_string(),
                    mime_type: "audio/mp4".to_string(),
                    bandwidth: 0,
                });
            }
        }

        Err(BiliError::StreamNotFound {
            bvid: bvid.to_string(),
            cid,
        })
    }

    /// Generate a Bilibili Web QR code for login.
    pub async fn generate_qrcode(&self) -> Result<QrCodeData> {
        let resp = self
            .get_json("https://passport.bilibili.com/x/passport-login/web/qrcode/generate")
            .await?;

        let code = resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        if code != 0 {
            return Err(BiliError::Api {
                code,
                message: resp
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("QR generate failed")
                    .to_string(),
            });
        }

        let data = resp
            .get("data")
            .ok_or_else(|| BiliError::Parse("Missing qrcode data".into()))?;

        Ok(QrCodeData {
            url: data
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string(),
            qrcode_key: data
                .get("qrcode_key")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string(),
        })
    }

    /// Poll QR code login status; when confirmed, capture Set-Cookie headers and load user profile.
    pub async fn poll_qrcode(&self, qrcode_key: &str) -> Result<QrPollResult> {
        let url = format!(
            "https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key={}",
            urlencoding::encode(qrcode_key)
        );
        let resp = self.http.get(&url).send().await?;

        let set_cookies: Vec<String> = resp
            .headers()
            .get_all(reqwest::header::SET_COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .filter_map(|s| s.split(';').next())
            .map(|s| s.trim().to_string())
            .collect();

        let json: Value = resp.json().await?;
        let data = json
            .get("data")
            .ok_or_else(|| BiliError::Parse("Missing poll data".into()))?;

        let code = data.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        let message = data
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string();

        if code == 0 && !set_cookies.is_empty() {
            let cookie_str = set_cookies.join("; ");
            self.set_cookie_string(cookie_str).await;
            let user = self.get_current_user().await.ok().flatten();
            return Ok(QrPollResult {
                code,
                message: "登录成功".to_string(),
                logged_in: true,
                user,
            });
        }

        Ok(QrPollResult {
            code,
            message,
            logged_in: false,
            user: None,
        })
    }

    /// Fetch logged-in user profile via nav API. Returns None in guest mode.
    pub async fn get_current_user(&self) -> Result<Option<UserProfile>> {
        let resp = self
            .get_json("https://api.bilibili.com/x/web-interface/nav")
            .await?;

        let data = match resp.get("data") {
            Some(d) => d,
            None => return Ok(None),
        };

        let is_login = data
            .get("isLogin")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if !is_login {
            return Ok(None);
        }

        Ok(Some(UserProfile {
            mid: data.get("mid").and_then(|v| v.as_u64()).unwrap_or(0),
            uname: data
                .get("uname")
                .and_then(|v| v.as_str())
                .unwrap_or("B站用户")
                .to_string(),
            face: data
                .get("face")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .replace("http://", "https://"),
            vip_status: data
                .get("vipStatus")
                .and_then(|v| v.as_i64())
                .unwrap_or(0),
        }))
    }

    /// Search videos on Bilibili via WBI search API.
    pub async fn search_videos(
        &self,
        keyword: &str,
        page: u32,
        order: Option<&str>,
        music_only: bool,
    ) -> Result<Vec<SearchResultItem>> {
        let _ = self.ensure_guest_cookies().await;
        let (img_key, sub_key) = self.get_wbi_keys().await?;

        let order_param = match order.unwrap_or("totalrank") {
            "click" => "click",
            "stow" => "stow",
            "pubdate" => "pubdate",
            _ => "totalrank",
        };
        let tids_param = if music_only { "3" } else { "0" };

        let query = wbi::sign_params(
            &[
                ("search_type", "video".to_string()),
                ("keyword", keyword.to_string()),
                ("order", order_param.to_string()),
                ("tids", tids_param.to_string()),
                ("page", page.max(1).to_string()),
                ("web_location", "1430654".to_string()),
            ],
            &img_key,
            &sub_key,
            None,
        );

        let url = format!("https://api.bilibili.com/x/web-interface/wbi/search/type?{query}");
        let search_referer = format!(
            "https://search.bilibili.com/all?keyword={}",
            urlencoding::encode(keyword)
        );
        let resp = self
            .get_json_with_headers(
                &url,
                Some(&search_referer),
                Some("https://search.bilibili.com"),
            )
            .await?;

        let code = resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        if code != 0 {
            return Err(friendly_api_error(
                code,
                resp.get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Search failed"),
            ));
        }

        let tag_re = Regex::new(r"<[^>]+>").expect("valid html tag regex");
        let mut items = Vec::new();

        if let Some(arr) = resp
            .get("data")
            .and_then(|d| d.get("result"))
            .and_then(|v| v.as_array())
        {
            for item in arr {
                let bvid = item
                    .get("bvid")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                if bvid.is_empty() {
                    continue;
                }

                let raw_title = item
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Untitled");
                let clean_title = tag_re
                    .replace_all(raw_title, "")
                    .replace("&amp;", "&")
                    .replace("&quot;", "\"")
                    .replace("&lt;", "<")
                    .replace("&gt;", ">");

                let raw_pic = item
                    .get("pic")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let cover = if raw_pic.starts_with("//") {
                    format!("https:{raw_pic}")
                } else {
                    raw_pic.replace("http://", "https://")
                };

                let dur_str = item
                    .get("duration")
                    .and_then(|v| v.as_str())
                    .unwrap_or("0:00");

                items.push(SearchResultItem {
                    bvid,
                    aid: item.get("aid").and_then(|v| v.as_u64()).unwrap_or(0),
                    title: clean_title,
                    author: item
                        .get("author")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Unknown UP")
                        .to_string(),
                    author_mid: item.get("mid").and_then(|v| v.as_u64()).unwrap_or(0),
                    cover,
                    duration: parse_colon_duration(dur_str),
                    play_count: item.get("play").and_then(|v| v.as_u64()).unwrap_or(0),
                });
            }
        }

        Ok(items)
    }

    /// Fetch all created favorite folders for the given user `mid`.
    pub async fn get_fav_folders(&self, mid: u64) -> Result<Vec<FavFolder>> {
        let url = format!(
            "https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid={mid}"
        );
        let resp = self.get_json(&url).await?;

        let code = resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        if code != 0 {
            return Err(BiliError::Api {
                code,
                message: resp
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Failed to load favorite folders")
                    .to_string(),
            });
        }

        let mut folders = Vec::new();
        if let Some(arr) = resp
            .get("data")
            .and_then(|d| d.get("list"))
            .and_then(|v| v.as_array())
        {
            for f in arr {
                folders.push(FavFolder {
                    id: f.get("id").and_then(|v| v.as_u64()).unwrap_or(0),
                    title: f
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or("默认收藏夹")
                        .to_string(),
                    media_count: f.get("media_count").and_then(|v| v.as_u64()).unwrap_or(0),
                });
            }
        }

        Ok(folders)
    }

    /// Fetch media items inside a Bilibili favorite folder.
    pub async fn get_fav_medias(&self, media_id: u64, page: u32) -> Result<Vec<FavMediaItem>> {
        let url = format!(
            "https://api.bilibili.com/x/v3/fav/resource/list?media_id={media_id}&pn={}&ps=20&platform=web",
            page.max(1)
        );
        let resp = self.get_json(&url).await?;

        let code = resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        if code != 0 {
            return Err(BiliError::Api {
                code,
                message: resp
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Failed to load favorite medias")
                    .to_string(),
            });
        }

        let mut items = Vec::new();
        if let Some(arr) = resp
            .get("data")
            .and_then(|d| d.get("medias"))
            .and_then(|v| v.as_array())
        {
            for m in arr {
                let bvid = m
                    .get("bvid")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                if bvid.is_empty() {
                    continue;
                }
                items.push(FavMediaItem {
                    bvid,
                    aid: m.get("id").and_then(|v| v.as_u64()).unwrap_or(0),
                    title: m
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Untitled")
                        .to_string(),
                    author: m
                        .get("upper")
                        .and_then(|u| u.get("name"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("Unknown UP")
                        .to_string(),
                    author_mid: m
                        .get("upper")
                        .and_then(|u| u.get("mid"))
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0),
                    cover: m
                        .get("cover")
                        .and_then(|v| v.as_str())
                        .unwrap_or_default()
                        .replace("http://", "https://"),
                    duration: m.get("duration").and_then(|v| v.as_u64()).unwrap_or(0),
                    page_count: m.get("page").and_then(|v| v.as_u64()).unwrap_or(1) as u32,
                });
            }
        }

        Ok(items)
    }

    /// Optional: report playback heartbeat to Bilibili watch history (only if logged in).
    pub async fn report_history(&self, aid: u64, cid: u64, played_time: u64) -> Result<()> {
        let cookie = self.cookie_header.read().await.clone();
        let csrf = extract_cookie_value(&cookie, "bili_jct");
        let Some(csrf) = csrf else {
            return Ok(());
        };

        let form = [
            ("aid", aid.to_string()),
            ("cid", cid.to_string()),
            ("played_time", played_time.to_string()),
            ("csrf", csrf),
        ];

        let _ = self
            .http
            .post("https://api.bilibili.com/x/click-interface/web/heartbeat")
            .header(COOKIE, cookie)
            .form(&form)
            .send()
            .await?;

        Ok(())
    }

    /// Fetch Bilibili related video recommendations for the given `bvid`.
    /// Follows Bilibili's native recommendation algorithm (personalized when logged in),
    /// while gently prioritizing music-category videos of reasonable song length.
    pub async fn get_related_tracks(&self, bvid: &str) -> Result<Vec<TrackRecord>> {
        let _ = self.ensure_guest_cookies().await;
        let clean_bvid = Self::extract_bvid(bvid)?;
        let url = format!(
            "https://api.bilibili.com/x/web-interface/archive/related?bvid={clean_bvid}"
        );
        let resp = self.get_json(&url).await?;

        let code = resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        if code != 0 {
            return Err(BiliError::Api {
                code,
                message: resp
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Failed to fetch related recommendations")
                    .to_string(),
            });
        }

        let mut music_preferred: Vec<TrackRecord> = Vec::new();
        let mut fallback_items: Vec<TrackRecord> = Vec::new();

        if let Some(arr) = resp.get("data").and_then(|v| v.as_array()) {
            for item in arr {
                let item_bvid = item
                    .get("bvid")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let cid = item.get("cid").and_then(|v| v.as_u64()).unwrap_or(0);
                if item_bvid.is_empty() || cid == 0 {
                    continue;
                }

                let aid = item.get("aid").and_then(|v| v.as_u64());
                let duration = item.get("duration").and_then(|v| v.as_u64()).unwrap_or(0);
                let tid = item.get("tid").and_then(|v| v.as_u64()).unwrap_or(0);
                let tname = item
                    .get("tname")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();

                let track = TrackRecord {
                    id: format!("{item_bvid}_{cid}"),
                    bvid: item_bvid,
                    aid,
                    cid,
                    title: item
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Untitled")
                        .to_string(),
                    subtitle: if tname.is_empty() {
                        None
                    } else {
                        Some(tname.to_string())
                    },
                    author: item
                        .get("owner")
                        .and_then(|o| o.get("name"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("Unknown UP")
                        .to_string(),
                    author_mid: item
                        .get("owner")
                        .and_then(|o| o.get("mid"))
                        .and_then(|v| v.as_u64()),
                    cover: item
                        .get("pic")
                        .and_then(|v| v.as_str())
                        .unwrap_or_default()
                        .replace("http://", "https://"),
                    duration,
                    page: 1,
                };

                if is_music_tid(tid) && (45..=900).contains(&duration) {
                    music_preferred.push(track);
                } else {
                    fallback_items.push(track);
                }
            }
        }

        music_preferred.extend(fallback_items);
        Ok(music_preferred)
    }

    /// Fetch official Bilibili chapter viewpoints (`view_points`) via `x/player/wbi/v2`
    /// and detect intro/outro chapters by chapter title keywords.
    pub async fn get_skip_segments(&self, bvid: &str, cid: u64) -> Vec<SkipSegment> {
        let Ok(clean_bvid) = Self::extract_bvid(bvid) else {
            return Vec::new();
        };
        let _ = self.ensure_guest_cookies().await;
        let Ok((img_key, sub_key)) = self.get_wbi_keys().await else {
            return Vec::new();
        };

        let query = wbi::sign_params(
            &[("bvid", clean_bvid), ("cid", cid.to_string())],
            &img_key,
            &sub_key,
            None,
        );
        let url = format!("https://api.bilibili.com/x/player/wbi/v2?{query}");

        let Ok(resp) = self.get_json(&url).await else {
            return Vec::new();
        };

        let mut segments = Vec::new();
        if let Some(points) = resp
            .get("data")
            .and_then(|d| d.get("view_points"))
            .and_then(|v| v.as_array())
        {
            for p in points {
                let content = p
                    .get("content")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .trim();
                let from = p.get("from").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let to = p.get("to").and_then(|v| v.as_f64()).unwrap_or(0.0);
                if to <= from + 1.0 || content.is_empty() {
                    continue;
                }

                if let Some(category) = classify_chapter_skip(content) {
                    segments.push(SkipSegment {
                        start: from,
                        end: to,
                        category: category.to_string(),
                        source: "bili_chapter".to_string(),
                    });
                }
            }
        }

        segments.sort_by(|a, b| a.start.total_cmp(&b.start));
        segments
    }

    /// Fetch daily music recommendations from Bilibili Music category ranking (rid=3, up to 100 tracks)
    /// and paginate into batches of 20 so "换一批" always returns a fresh slice.
    /// Fetch fresh tracks from a specific Bilibili music sub-region dynamic feed.
    pub async fn get_region_dynamic(
        &self,
        rid: u32,
        pn: u32,
        ps: u32,
    ) -> Result<Vec<TrackRecord>> {
        let _ = self.ensure_guest_cookies().await;
        let url = format!(
            "https://api.bilibili.com/x/web-interface/dynamic/region?rid={rid}&pn={}&ps={}",
            pn.max(1),
            ps.clamp(5, 50)
        );
        let resp = self.get_json(&url).await?;
        let mut tracks = Vec::new();
        if let Some(arr) = resp
            .get("data")
            .and_then(|d| d.get("archives"))
            .and_then(|v| v.as_array())
        {
            for item in arr {
                if let Some(t) = parse_archive_track(item) {
                    tracks.push(t);
                }
            }
        }
        Ok(tracks)
    }

    /// Personalized, non-repeating home recommendations.
    /// - When logged in (or when local play history / playlists exist), prioritizes
    ///   Bilibili's `archive/related` algorithm seeded from random recent tracks,
    ///   mixed with fresh music sub-region dynamics for discovery.
    /// - Filters out `exclude_bvids` and shuffles with fresh per-call entropy so
    ///   every refresh and every new day produces a fresh list.
    pub async fn get_personalized_recommendations(
        &self,
        seed_bvids: &[String],
        fav_mids: &[u64],
        fav_authors: &[String],
        exclude_bvids: &[String],
        is_logged_in: bool,
    ) -> Result<Vec<TrackRecord>> {
        use std::collections::HashSet;

        let entropy = uuid::Uuid::new_v4().as_u128();
        let mut rng_state = (entropy as u64) ^ ((entropy >> 64) as u64) ^ 0x9e37_79b9_7f4a_7c15;
        let mut next_u64 = || -> u64 {
            rng_state ^= rng_state << 13;
            rng_state ^= rng_state >> 7;
            rng_state ^= rng_state << 17;
            rng_state
        };

        // Music sub-regions: 原创(28), 翻唱(31), VOCALOID(30), 演奏(59), MV(193), 音乐现场(29), 音乐综合(130)
        let mut region_pool: Vec<u32> = vec![28, 31, 30, 59, 193, 29, 130];
        for i in (1..region_pool.len()).rev() {
            let j = (next_u64() as usize) % (i + 1);
            region_pool.swap(i, j);
        }

        let mut seeds: Vec<String> = seed_bvids.to_vec();
        for i in (1..seeds.len()).rev() {
            let j = (next_u64() as usize) % (i + 1);
            seeds.swap(i, j);
        }

        let max_seeds = if is_logged_in { 3 } else { 2 };
        let chosen_seeds: Vec<String> = seeds.into_iter().take(max_seeds).collect();

        let mut candidates: Vec<TrackRecord> = Vec::new();

        // 1. Personalized related recommendations from recent listening / playlists
        for bvid in &chosen_seeds {
            if let Ok(rel) = self.get_related_tracks(bvid).await {
                candidates.extend(rel);
            }
        }

        // 2. Fresh music sub-region dynamic feeds (randomized sub-region & page)
        let region_count = if chosen_seeds.is_empty() { 2 } else { 1 };
        for rid in region_pool.into_iter().take(region_count) {
            let random_pn = ((next_u64() % 8) + 1) as u32;
            if let Ok(mut dyn_tracks) = self.get_region_dynamic(rid, random_pn, 20).await {
                // Keep reasonable music-length tracks (45s..=25m)
                dyn_tracks.retain(|t| t.duration == 0 || (45..=1500).contains(&t.duration));
                candidates.extend(dyn_tracks);
            }
        }

        // 3. Fallback to music ranking only if still sparse
        if candidates.len() < 16 {
            if let Ok(rank_tracks) = self
                .get_daily_recommendations(((next_u64() % 5) + 1) as u32)
                .await
            {
                candidates.extend(rank_tracks);
            }
        }

        let excluded: HashSet<&str> = exclude_bvids.iter().map(|s| s.as_str()).collect();
        let seed_set: HashSet<&str> = chosen_seeds.iter().map(|s| s.as_str()).collect();
        let fav_mid_set: HashSet<u64> = fav_mids.iter().copied().collect();
        let fav_author_set: HashSet<String> =
            fav_authors.iter().map(|s| s.to_lowercase()).collect();

        let mut seen: HashSet<String> = HashSet::new();
        let mut preferred: Vec<TrackRecord> = Vec::new();
        let mut fresh: Vec<TrackRecord> = Vec::new();
        let mut fallback: Vec<TrackRecord> = Vec::new();

        for track in candidates {
            if !seen.insert(track.bvid.clone()) {
                continue;
            }
            if seed_set.contains(track.bvid.as_str()) {
                continue;
            }
            if excluded.contains(track.bvid.as_str()) {
                fallback.push(track);
                continue;
            }
            let is_fav_artist = track
                .author_mid
                .map(|m| fav_mid_set.contains(&m))
                .unwrap_or(false)
                || fav_author_set.contains(&track.author.to_lowercase());
            if is_fav_artist {
                preferred.push(track);
            } else {
                fresh.push(track);
            }
        }

        // Shuffle each bucket so every refresh yields a genuinely new order & selection
        for bucket in [&mut preferred, &mut fresh, &mut fallback] {
            for i in (1..bucket.len()).rev() {
                let j = (next_u64() as usize) % (i + 1);
                bucket.swap(i, j);
            }
        }

        const RESULT_SIZE: usize = 20;
        let mut result = Vec::with_capacity(RESULT_SIZE);
        for track in preferred
            .into_iter()
            .chain(fresh.into_iter())
            .chain(fallback.into_iter())
        {
            if result.len() >= RESULT_SIZE {
                break;
            }
            result.push(track);
        }

        Ok(result)
    }

    pub async fn get_daily_recommendations(&self, page: u32) -> Result<Vec<TrackRecord>> {
        let _ = self.ensure_guest_cookies().await;
        let (img_key, sub_key) = self.get_wbi_keys().await?;
        let query = wbi::sign_params(
            &[("rid", "3".to_string()), ("type", "all".to_string())],
            &img_key,
            &sub_key,
            None,
        );
        let rank_url = format!("https://api.bilibili.com/x/web-interface/ranking/v2?{query}");
        let resp = self.get_json(&rank_url).await?;

        let mut all_tracks = Vec::new();
        if let Some(arr) = resp
            .get("data")
            .and_then(|d| d.get("list"))
            .and_then(|v| v.as_array())
        {
            for item in arr {
                if let Some(t) = parse_archive_track(item) {
                    all_tracks.push(t);
                }
            }
        }

        if all_tracks.is_empty() {
            return Ok(all_tracks);
        }

        const PAGE_SIZE: usize = 20;
        let total_pages = all_tracks.len().div_ceil(PAGE_SIZE).max(1);
        let page_idx = (page.saturating_sub(1) as usize) % total_pages;
        let start = page_idx * PAGE_SIZE;
        let end = (start + PAGE_SIZE).min(all_tracks.len());

        Ok(all_tracks[start..end].to_vec())
    }

    /// Fetch Bilibili real-time search suggestions (guest-friendly, fast).
    pub async fn get_search_suggestions(&self, term: &str) -> Vec<String> {
        let trimmed = term.trim();
        if trimmed.is_empty() {
            return Vec::new();
        }
        let url = format!(
            "https://s.search.bilibili.com/main/suggest?term={}&main_ver=v1",
            urlencoding::encode(trimmed)
        );
        let Ok(resp) = self
            .http
            .get(&url)
            .timeout(Duration::from_secs(3))
            .send()
            .await
        else {
            return Vec::new();
        };
        let Ok(json) = resp.json::<Value>().await else {
            return Vec::new();
        };

        let mut suggestions = Vec::new();
        if let Some(tags) = json
            .get("result")
            .and_then(|r| r.get("tag"))
            .and_then(|t| t.as_array())
        {
            for tag in tags.iter().take(8) {
                if let Some(val) = tag.get("value").and_then(|v| v.as_str()) {
                    let s = val.trim();
                    if !s.is_empty() && !suggestions.iter().any(|x| x == s) {
                        suggestions.push(s.to_string());
                    }
                }
            }
        }
        suggestions
    }

    /// Fetch UP (artist) basic profile via public card API (guest-friendly).
    pub async fn get_artist_info(&self, mid: u64) -> Result<ArtistRecord> {
        let _ = self.ensure_guest_cookies().await;
        let url = format!("https://api.bilibili.com/x/web-interface/card?mid={mid}");
        let resp = self.get_json(&url).await?;

        let code = resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        if code != 0 {
            return Err(BiliError::Api {
                code,
                message: resp
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Failed to fetch artist profile")
                    .to_string(),
            });
        }

        let card = resp
            .get("data")
            .and_then(|d| d.get("card"))
            .ok_or_else(|| BiliError::Parse("Missing artist card data".into()))?;

        let sign = card
            .get("sign")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        Ok(ArtistRecord {
            mid,
            name: card
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("B站 UP主")
                .to_string(),
            face: card
                .get("face")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .replace("http://", "https://"),
            sign,
        })
    }

    /// Fetch an UP's published videos via WBI space archive search API.
    pub async fn get_artist_videos(
        &self,
        mid: u64,
        page: u32,
        keyword: Option<&str>,
    ) -> Result<Vec<SearchResultItem>> {
        let _ = self.ensure_guest_cookies().await;
        let (img_key, sub_key) = self.get_wbi_keys().await?;

        let mut params = vec![
            ("mid", mid.to_string()),
            ("ps", "30".to_string()),
            ("pn", page.max(1).to_string()),
            ("order", "pubdate".to_string()),
            ("platform", "web".to_string()),
            ("web_location", "1550101".to_string()),
            ("dm_img_list", "[]".to_string()),
            (
                "dm_img_str",
                "V2ViR0wgMS4wIChPcGVuR0wgRVMgMi4wIENocm9taXVtKQ".to_string(),
            ),
            (
                "dm_cover_img_str",
                "QU5HTEUgKEFwcGxlLCBBTkdMRSBNZXRhbCBSZW5kZXJlcjogQXBwbGUgTTEsIFVuc3BlY2lmaWVkIFZlcnNpb24pR29vZ2xlIEluYy4gKEFwcGxlKQ"
                    .to_string(),
            ),
            (
                "dm_img_inter",
                r#"{"ds":[],"wh":[0,0,0],"of":[0,0,0]}"#.to_string(),
            ),
        ];
        if let Some(kw) = keyword.map(str::trim).filter(|s| !s.is_empty()) {
            params.push(("keyword", kw.to_string()));
        }

        let query = wbi::sign_params(&params, &img_key, &sub_key, None);

        let url = format!("https://api.bilibili.com/x/space/wbi/arc/search?{query}");
        let space_referer = format!("https://space.bilibili.com/{mid}/video");
        let resp = self
            .get_json_with_headers(&url, Some(&space_referer), Some("https://space.bilibili.com"))
            .await?;

        let code = resp.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
        if code != 0 {
            return Err(friendly_api_error(
                code,
                resp.get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Failed to load UP videos"),
            ));
        }

        let mut items = Vec::new();
        if let Some(arr) = resp
            .get("data")
            .and_then(|d| d.get("list"))
            .and_then(|l| l.get("vlist"))
            .and_then(|v| v.as_array())
        {
            for item in arr {
                let bvid = item
                    .get("bvid")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                if bvid.is_empty() {
                    continue;
                }
                let raw_pic = item
                    .get("pic")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let cover = if raw_pic.starts_with("//") {
                    format!("https:{raw_pic}")
                } else {
                    raw_pic.replace("http://", "https://")
                };
                let dur_str = item
                    .get("length")
                    .and_then(|v| v.as_str())
                    .unwrap_or("0:00");

                items.push(SearchResultItem {
                    bvid,
                    aid: item.get("aid").and_then(|v| v.as_u64()).unwrap_or(0),
                    title: item
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Untitled")
                        .to_string(),
                    author: item
                        .get("author")
                        .and_then(|v| v.as_str())
                        .unwrap_or("UP主")
                        .to_string(),
                    author_mid: mid,
                    cover,
                    duration: parse_colon_duration(dur_str),
                    play_count: item.get("play").and_then(|v| v.as_u64()).unwrap_or(0),
                });
            }
        }

        Ok(items)
    }

    /// Fetch Bilibili public XML danmaku for a given `cid`, inflate if raw-deflated,
    /// and sparsely sample clean, non-repetitive items for ambient music overlay.
    pub async fn get_danmaku(&self, cid: u64) -> Vec<DanmakuItem> {
        let url = format!("https://comment.bilibili.com/{cid}.xml");
        let Ok(resp) = self.http.get(&url).timeout(Duration::from_secs(6)).send().await else {
            return Vec::new();
        };
        if !resp.status().is_success() {
            return Vec::new();
        }
        let Ok(bytes) = resp.bytes().await else {
            return Vec::new();
        };

        let xml = if bytes.starts_with(b"<?xml") || bytes.starts_with(b"<i>") {
            String::from_utf8_lossy(&bytes).into_owned()
        } else {
            let mut decoder = DeflateDecoder::new(&bytes[..]);
            let mut out = String::new();
            if decoder.read_to_string(&mut out).is_ok() && !out.is_empty() {
                out
            } else {
                String::from_utf8_lossy(&bytes).into_owned()
            }
        };

        let re = Regex::new(r#"<d p="([^"]+)">([^<]+)</d>"#).expect("valid danmaku regex");
        let mut raw_items: Vec<DanmakuItem> = Vec::new();

        for cap in re.captures_iter(&xml) {
            let p = cap.get(1).map(|m| m.as_str()).unwrap_or_default();
            let text_raw = cap.get(2).map(|m| m.as_str()).unwrap_or_default().trim();
            let time = p
                .split(',')
                .next()
                .and_then(|s| s.parse::<f64>().ok())
                .unwrap_or(-1.0);
            if time < 0.0 || text_raw.is_empty() {
                continue;
            }

            let text = text_raw
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'");

            let char_len = text.chars().count();
            if !(2..=34).contains(&char_len) {
                continue;
            }

            raw_items.push(DanmakuItem { time, text });
        }

        raw_items.sort_by(|a, b| a.time.total_cmp(&b.time));

        // Sparse sampling: at most 1 item every 1.8s and deduplicate recent texts
        let mut sampled: Vec<DanmakuItem> = Vec::new();
        let mut last_time = -10.0_f64;
        for item in raw_items {
            if item.time - last_time < 1.8 {
                continue;
            }
            let recent_dup = sampled
                .iter()
                .rev()
                .take(6)
                .any(|prev| prev.text == item.text);
            if recent_dup {
                continue;
            }
            last_time = item.time;
            sampled.push(item);
            if sampled.len() >= 300 {
                break;
            }
        }

        sampled
    }

    /// Fetch Bilibili CC / AI subtitles from `x/player/wbi/v2` and convert them into synced lyrics.
    pub async fn get_lyrics(&self, bvid: &str, cid: u64) -> LyricsResponse {
        let cookie = self.cookie_string().await;
        let has_login = cookie.contains("SESSDATA=");

        let Ok((img_key, sub_key)) = self.get_wbi_keys().await else {
            return LyricsResponse {
                lines: Vec::new(),
                source_label: String::new(),
                is_ai: false,
                requires_login: !has_login,
            };
        };

        let cid_str = cid.to_string();
        let query = wbi::sign_params(
            &[("bvid", bvid.to_string()), ("cid", cid_str)],
            &img_key,
            &sub_key,
            None,
        );
        let url = format!("https://api.bilibili.com/x/player/wbi/v2?{query}");

        let Ok(resp) = self.get_json(&url).await else {
            return LyricsResponse {
                lines: Vec::new(),
                source_label: String::new(),
                is_ai: false,
                requires_login: !has_login,
            };
        };

        let Some(subtitles) = resp
            .get("data")
            .and_then(|d| d.get("subtitle"))
            .and_then(|s| s.get("subtitles"))
            .and_then(|v| v.as_array())
        else {
            return LyricsResponse {
                lines: Vec::new(),
                source_label: String::new(),
                is_ai: false,
                requires_login: !has_login,
            };
        };

        // Rank subtitle tracks: manual Chinese > manual other > AI Chinese > any available
        let mut best: Option<(u8, String, String, bool)> = None;
        for sub in subtitles {
            let lan = sub.get("lan").and_then(|v| v.as_str()).unwrap_or_default();
            let lan_doc = sub
                .get("lan_doc")
                .and_then(|v| v.as_str())
                .unwrap_or(lan)
                .to_string();
            let raw_url = sub
                .get("subtitle_url")
                .and_then(|v| v.as_str())
                .unwrap_or_default();
            if raw_url.is_empty() {
                continue;
            }
            let full_url = if raw_url.starts_with("//") {
                format!("https:{raw_url}")
            } else {
                raw_url.replace("http://", "https://")
            };
            let is_ai = lan.starts_with("ai-") || lan_doc.contains("AI");
            let score = match lan {
                "zh-CN" | "zh-Hans" | "zh-Hant" => 100,
                l if !is_ai && l.starts_with("zh") => 95,
                _ if !is_ai => 80,
                "ai-zh" => 60,
                _ => 40,
            };
            if best.as_ref().map(|b| score > b.0).unwrap_or(true) {
                best = Some((score, full_url, lan_doc, is_ai));
            }
        }

        let Some((_, sub_url, source_label, is_ai)) = best else {
            return LyricsResponse {
                lines: Vec::new(),
                source_label: String::new(),
                is_ai: false,
                requires_login: !has_login,
            };
        };

        let Ok(sub_resp) = self
            .http
            .get(&sub_url)
            .timeout(Duration::from_secs(8))
            .send()
            .await
        else {
            return LyricsResponse {
                lines: Vec::new(),
                source_label,
                is_ai,
                requires_login: false,
            };
        };

        let Ok(json) = sub_resp.json::<Value>().await else {
            return LyricsResponse {
                lines: Vec::new(),
                source_label,
                is_ai,
                requires_login: false,
            };
        };

        let mut lines = Vec::new();
        if let Some(body) = json.get("body").and_then(|v| v.as_array()) {
            for item in body {
                let from = item.get("from").and_then(|v| v.as_f64()).unwrap_or(0.0);
                let to = item.get("to").and_then(|v| v.as_f64()).unwrap_or(from);
                let content = item
                    .get("content")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .trim()
                    .to_string();
                if !content.is_empty() {
                    lines.push(LyricLine { from, to, content });
                }
            }
        }

        LyricsResponse {
            lines,
            source_label,
            is_ai,
            requires_login: false,
        }
    }
}

fn parse_archive_track(item: &Value) -> Option<TrackRecord> {
    let bvid = item.get("bvid")?.as_str()?.to_string();
    let cid = item.get("cid")?.as_u64()?;
    if bvid.is_empty() || cid == 0 {
        return None;
    }

    let duration = item.get("duration").and_then(|v| v.as_u64()).unwrap_or(0);
    // Filter out super-short clips (<30s) or multi-hour livestreams (>30m) for music discovery
    if duration > 0 && !(30..=1800).contains(&duration) {
        return None;
    }

    let tname = item
        .get("tname")
        .and_then(|v| v.as_str())
        .unwrap_or_default();

    Some(TrackRecord {
        id: format!("{bvid}_{cid}"),
        bvid,
        aid: item.get("aid").and_then(|v| v.as_u64()),
        cid,
        title: item
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled")
            .to_string(),
        subtitle: if tname.is_empty() {
            None
        } else {
            Some(tname.to_string())
        },
        author: item
            .get("owner")
            .and_then(|o| o.get("name"))
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown UP")
            .to_string(),
        author_mid: item
            .get("owner")
            .and_then(|o| o.get("mid"))
            .and_then(|v| v.as_u64()),
        cover: item
            .get("pic")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .replace("http://", "https://"),
        duration,
        page: 1,
    })
}

fn classify_chapter_skip(title: &str) -> Option<&'static str> {
    let lower = title.to_lowercase();
    let intro_keywords = ["片头", "开场", "前言", "闲聊", "导入", "intro", "opening"];
    if intro_keywords.iter().any(|kw| lower.contains(kw)) {
        return Some("intro");
    }

    let outro_keywords = [
        "片尾", "结尾", "结语", "致谢", "鸣谢", "花絮", "幕后", "下期", "三连", "outro", "ending",
    ];
    if outro_keywords.iter().any(|kw| lower.contains(kw)) {
        return Some("outro");
    }

    None
}

/// Common Bilibili Music category & sub-category tids:
/// 3 (Music), 28 (Original), 29 (Live), 30 (VOCALOID), 31 (Cover), 59 (Performance),
/// 130 (Music Misc), 193 (MV), 194 (Electric/Synth), 243 (Music Commentary), 244 (Music Teaching)
fn is_music_tid(tid: u64) -> bool {
    matches!(tid, 3 | 28 | 29 | 30 | 31 | 59 | 130 | 193 | 194 | 243 | 244)
}

fn friendly_api_error(code: i64, raw_msg: &str) -> BiliError {
    let message = match code {
        -352 | -412 => {
            "触发 B站访客频控，请稍候几秒重试，或扫码登录 B站账号以获得更稳定体验".to_string()
        }
        -404 => "未找到对应内容，视频可能已被删除或设为私密".to_string(),
        _ => raw_msg.to_string(),
    };
    BiliError::Api { code, message }
}

fn parse_colon_duration(input: &str) -> u64 {
    let parts: Vec<u64> = input
        .split(':')
        .filter_map(|p| p.trim().parse::<u64>().ok())
        .collect();
    match parts.as_slice() {
        [m, s] => m * 60 + s,
        [h, m, s] => h * 3600 + m * 60 + s,
        [s] => *s,
        _ => 0,
    }
}

fn extract_cookie_value(cookie_header: &str, key: &str) -> Option<String> {
    let prefix = format!("{key}=");
    cookie_header.split(';').find_map(|part| {
        let trimmed = part.trim();
        trimmed.strip_prefix(&prefix).map(|v| v.to_string())
    })
}
