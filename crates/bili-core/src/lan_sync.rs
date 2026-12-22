use crate::error::{BiliError, Result};
use crate::models::LocalBackupData;
use axum::extract::{Query, State};
use axum::http::{header, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use serde::{Deserialize, Serialize};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket as StdUdpSocket};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::net::{TcpListener, UdpSocket};
use tokio::sync::watch;
use uuid::Uuid;

pub const LAN_DISCOVERY_PORT: u16 = 45889;
const SESSION_TTL_SECS: u64 = 300; // 5 minutes
const MAX_FAILED_CODE_ATTEMPTS: usize = 12;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSyncSessionInfo {
    pub code: String,
    pub ip: String,
    pub port: u16,
    pub url: String,
    pub sync_url: String,
    pub expires_at: i64,
}

struct ActiveSession {
    info: LanSyncSessionInfo,
    shutdown_tx: watch::Sender<bool>,
}

#[derive(Clone)]
struct SyncServerState {
    code: String,
    token: String,
    backup_json: String,
    failed_attempts: Arc<AtomicUsize>,
    summary_text: String,
}

#[derive(Deserialize)]
struct SyncQuery {
    token: Option<String>,
    code: Option<String>,
}

pub struct LanSyncManager {
    active: Mutex<Option<ActiveSession>>,
}

impl Default for LanSyncManager {
    fn default() -> Self {
        Self::new()
    }
}

impl LanSyncManager {
    pub fn new() -> Self {
        Self {
            active: Mutex::new(None),
        }
    }

    pub async fn start(&self, backup: &LocalBackupData) -> Result<LanSyncSessionInfo> {
        self.stop();

        let backup_json = serde_json::to_string_pretty(backup)
            .map_err(|e| BiliError::Sync(format!("序列化同步数据失败: {e}")))?;

        let summary_text = format!(
            "{} 个歌单 · {} 位收藏 UP 主 · {} 条最近播放",
            backup.playlists.len(),
            backup.favorite_artists.len(),
            backup.play_history.len()
        );

        let token = Uuid::new_v4().simple().to_string();
        let code = generate_four_digit_code();
        let lan_ip = detect_lan_ipv4().unwrap_or(Ipv4Addr::LOCALHOST);

        let listener = TcpListener::bind(("0.0.0.0", 0))
            .await
            .map_err(|e| BiliError::Sync(format!("无法启动局域网同步服务: {e}")))?;
        let port = listener
            .local_addr()
            .map_err(|e| BiliError::Sync(e.to_string()))?
            .port();

        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let expires_at = now_ms + (SESSION_TTL_SECS as i64) * 1000;

        let url = format!("http://{lan_ip}:{port}/?token={token}");
        let sync_url = format!("http://{lan_ip}:{port}/sync?token={token}");

        let info = LanSyncSessionInfo {
            code: code.clone(),
            ip: lan_ip.to_string(),
            port,
            url,
            sync_url,
            expires_at,
        };

        let (shutdown_tx, mut http_shutdown_rx) = watch::channel(false);
        let udp_shutdown_rx = shutdown_tx.subscribe();
        let timeout_tx = shutdown_tx.clone();

        let server_state = SyncServerState {
            code: code.clone(),
            token: token.clone(),
            backup_json,
            failed_attempts: Arc::new(AtomicUsize::new(0)),
            summary_text,
        };

        let app = Router::new()
            .route("/", get(handle_landing_page))
            .route("/sync", get(handle_sync_data))
            .with_state(server_state);

        // 1. Spawn temporary LAN HTTP server
        tokio::spawn(async move {
            let server = axum::serve(listener, app).with_graceful_shutdown(async move {
                while !*http_shutdown_rx.borrow() {
                    if http_shutdown_rx.changed().await.is_err() {
                        break;
                    }
                }
            });
            let _ = server.await;
        });

        // 2. Spawn UDP discovery responder so peers only need the 4-digit code
        let udp_code = code.clone();
        let udp_token = token.clone();
        tokio::spawn(async move {
            run_udp_responder(port, udp_code, udp_token, udp_shutdown_rx).await;
        });

        // 3. Auto-expire after SESSION_TTL_SECS
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_secs(SESSION_TTL_SECS)).await;
            let _ = timeout_tx.send(true);
        });

        let mut guard = self.active.lock().expect("lan sync mutex poisoned");
        *guard = Some(ActiveSession {
            info: info.clone(),
            shutdown_tx,
        });

        Ok(info)
    }

    pub fn stop(&self) {
        let mut guard = self.active.lock().expect("lan sync mutex poisoned");
        if let Some(session) = guard.take() {
            let _ = session.shutdown_tx.send(true);
        }
    }

    pub fn current_session(&self) -> Option<LanSyncSessionInfo> {
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let mut guard = self.active.lock().expect("lan sync mutex poisoned");
        if let Some(session) = guard.as_ref() {
            if session.info.expires_at > now_ms {
                return Some(session.info.clone());
            }
        }
        if let Some(expired) = guard.take() {
            let _ = expired.shutdown_tx.send(true);
        }
        None
    }
}

impl Drop for LanSyncManager {
    fn drop(&mut self) {
        self.stop();
    }
}

fn generate_four_digit_code() -> String {
    let bytes = Uuid::new_v4().into_bytes();
    let num = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
    let code = 1000 + (num % 9000);
    format!("{code:04}")
}

/// Detect the primary LAN IPv4 address without sending any real network packets.
pub fn detect_lan_ipv4() -> Option<Ipv4Addr> {
    for probe in ["8.8.8.8:80", "223.5.5.5:80", "1.1.1.1:80"] {
        if let Ok(sock) = StdUdpSocket::bind("0.0.0.0:0") {
            if sock.connect(probe).is_ok() {
                if let Ok(SocketAddr::V4(v4)) = sock.local_addr() {
                    let ip = *v4.ip();
                    if !ip.is_loopback() && !ip.is_unspecified() {
                        return Some(ip);
                    }
                }
            }
        }
    }
    None
}

async fn run_udp_responder(
    http_port: u16,
    code: String,
    token: String,
    mut shutdown_rx: watch::Receiver<bool>,
) {
    let socket = match UdpSocket::bind(("0.0.0.0", LAN_DISCOVERY_PORT)).await {
        Ok(s) => s,
        Err(err) => {
            tracing::warn!(
                "LAN sync UDP responder could not bind port {}: {} (QR/URL sync still works)",
                LAN_DISCOVERY_PORT,
                err
            );
            return;
        }
    };

    let expected_prefix = format!("BILIMUSIC_SYNC_DISCOVER:{code}");
    let reply_payload = format!("BILIMUSIC_SYNC_OFFER:{http_port}:{token}");
    let mut buf = [0u8; 256];

    loop {
        tokio::select! {
            _ = shutdown_rx.changed() => {
                if *shutdown_rx.borrow() {
                    break;
                }
            }
            recv = socket.recv_from(&mut buf) => {
                if let Ok((len, peer)) = recv {
                    if let Ok(msg) = std::str::from_utf8(&buf[..len]) {
                        if msg.trim() == expected_prefix {
                            let _ = socket.send_to(reply_payload.as_bytes(), peer).await;
                        }
                    }
                }
            }
        }
    }
}

async fn handle_landing_page(
    State(state): State<SyncServerState>,
    Query(query): Query<SyncQuery>,
) -> Response {
    let token_ok = query.token.as_deref() == Some(state.token.as_str());
    if !token_ok {
        return (
            StatusCode::FORBIDDEN,
            Html("<h3>同步链接无效或已过期，请在发送端重新开启局域网同步。</h3>".to_string()),
        )
            .into_response();
    }

    let sync_path = format!("/sync?token={}", state.token);
    let html = format!(
        r#"<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <title>BiliMusic 局域网同步</title>
  <style>
    body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f8f9fb; color: #18191c; margin: 0; padding: 24px 16px; display: flex; justify-content: center; }}
    .card {{ width: 100%; max-width: 420px; background: #fff; border-radius: 20px; padding: 24px; box-shadow: 0 10px 30px rgba(0,0,0,0.06); }}
    h1 {{ font-size: 18px; margin: 0 0 8px; }}
    p {{ font-size: 13px; color: #61666d; line-height: 1.6; margin: 0 0 16px; }}
    .badge {{ display: inline-block; background: rgba(251,114,153,0.12); color: #fb7299; font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 999px; margin-bottom: 14px; }}
    .code {{ font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #fb7299; text-align: center; background: #fff5f8; border-radius: 14px; padding: 12px; margin-bottom: 16px; }}
    button, a.btn {{ display: block; width: 100%; box-sizing: border-box; text-align: center; text-decoration: none; border: none; border-radius: 12px; padding: 12px 16px; font-size: 14px; font-weight: 600; cursor: pointer; margin-bottom: 10px; }}
    .primary {{ background: #fb7299; color: #fff; }}
    .secondary {{ background: #f1f2f3; color: #18191c; }}
    #msg {{ font-size: 12px; color: #10b981; text-align: center; min-height: 18px; }}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">BiliMusic 局域网同步</div>
    <h1>已连接到发送端设备</h1>
    <p>{summary}（不含 B站登录态）</p>
    <div class="code">{code}</div>
    <p>打开本机 <b>BiliMusic → 设置 → 局域网同步</b>，输入上方 4 位同步码，或复制下方链接粘贴即可一键同步。</p>
    <button class="primary" onclick="copySyncUrl()">复制同步链接</button>
    <a class="btn secondary" href="{sync_path}" download="bilimusic-backup.json">下载备份 JSON 文件</a>
    <div id="msg"></div>
  </div>
  <script>
    function copySyncUrl() {{
      const url = location.origin + "{sync_path}";
      if (navigator.clipboard && navigator.clipboard.writeText) {{
        navigator.clipboard.writeText(url).then(() => {{
          document.getElementById('msg').textContent = '已复制同步链接，回到 BiliMusic 粘贴即可恢复';
        }}).catch(() => fallbackCopy(url));
      }} else {{
        fallbackCopy(url);
      }}
    }}
    function fallbackCopy(text) {{
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      document.getElementById('msg').textContent = '已复制同步链接，回到 BiliMusic 粘贴即可恢复';
    }}
  </script>
</body>
</html>"#,
        summary = state.summary_text,
        code = state.code,
        sync_path = sync_path,
    );
    Html(html).into_response()
}

async fn handle_sync_data(
    State(state): State<SyncServerState>,
    Query(query): Query<SyncQuery>,
) -> Response {
    let token_ok = query.token.as_deref() == Some(state.token.as_str());
    let code_ok = if let Some(c) = query.code.as_deref() {
        if state.failed_attempts.load(Ordering::Relaxed) >= MAX_FAILED_CODE_ATTEMPTS {
            false
        } else if c.trim() == state.code {
            true
        } else {
            state.failed_attempts.fetch_add(1, Ordering::Relaxed);
            false
        }
    } else {
        false
    };

    if !token_ok && !code_ok {
        return (
            StatusCode::FORBIDDEN,
            "同步口令无效或错误次数过多，请重新开启局域网同步",
        )
            .into_response();
    }

    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/json; charset=utf-8")],
        state.backup_json.clone(),
    )
        .into_response()
}

fn is_allowed_lan_host(host: &str) -> bool {
    if host.eq_ignore_ascii_case("localhost") {
        return true;
    }
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => ip.is_private() || ip.is_loopback() || ip.is_link_local(),
        Ok(IpAddr::V6(ip)) => ip.is_loopback(),
        Err(_) => false,
    }
}

/// Discover a peer on the same Wi-Fi / LAN using only its 4-digit pairing code,
/// then pull its LocalBackupData over HTTP.
pub async fn discover_and_pull_by_code(code: &str) -> Result<LocalBackupData> {
    let clean = code.trim();
    if clean.len() != 4 || !clean.chars().all(|c| c.is_ascii_digit()) {
        return Err(BiliError::InvalidInput("请输入 4 位数字同步码".into()));
    }

    let socket = UdpSocket::bind("0.0.0.0:0")
        .await
        .map_err(|e| BiliError::Sync(format!("无法创建局域网发现套接字: {e}")))?;
    socket
        .set_broadcast(true)
        .map_err(|e| BiliError::Sync(format!("无法开启局域网广播: {e}")))?;

    let mut targets: Vec<SocketAddr> = vec![
        SocketAddr::from((Ipv4Addr::BROADCAST, LAN_DISCOVERY_PORT)),
        SocketAddr::from((Ipv4Addr::LOCALHOST, LAN_DISCOVERY_PORT)),
    ];
    if let Some(local_ip) = detect_lan_ipv4() {
        let octets = local_ip.octets();
        let subnet_broadcast = Ipv4Addr::new(octets[0], octets[1], octets[2], 255);
        targets.push(SocketAddr::from((subnet_broadcast, LAN_DISCOVERY_PORT)));
    }

    let probe_msg = format!("BILIMUSIC_SYNC_DISCOVER:{clean}");
    let mut buf = [0u8; 256];

    for _round in 0..4 {
        for target in &targets {
            let _ = socket.send_to(probe_msg.as_bytes(), target).await;
        }
        let deadline = tokio::time::Instant::now() + Duration::from_millis(650);
        loop {
            let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
            if remaining.is_zero() {
                break;
            }
            match tokio::time::timeout(remaining, socket.recv_from(&mut buf)).await {
                Ok(Ok((len, peer))) => {
                    if let Ok(reply) = std::str::from_utf8(&buf[..len]) {
                        if let Some(rest) = reply.trim().strip_prefix("BILIMUSIC_SYNC_OFFER:") {
                            let mut parts = rest.splitn(2, ':');
                            if let (Some(port_str), Some(token)) = (parts.next(), parts.next()) {
                                if let Ok(port) = port_str.parse::<u16>() {
                                    let url =
                                        format!("http://{}:{}/sync?token={}", peer.ip(), port, token);
                                    return fetch_backup_from_lan_url(&url).await;
                                }
                            }
                        }
                    }
                }
                _ => break,
            }
        }
    }

    Err(BiliError::Sync(
        "未在当前局域网找到匹配该 4 位码的设备，请确认两台设备在同一 Wi-Fi 下且对方已开启同步（若路由器开启了 AP 隔离，可粘贴对方的同步链接或 IP:端口）。"
            .into(),
    ))
}

fn normalize_sync_url(trimmed: &str, code: Option<&str>) -> Result<String> {
    // Normalize URL (support raw `192.168.1.5:54321` as well as full `http://...`)
    let with_scheme = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("http://{trimmed}")
    };

    let mut parsed = reqwest::Url::parse(&with_scheme)
        .map_err(|e| BiliError::InvalidInput(format!("同步地址格式无效: {e}")))?;

    let host = parsed
        .host_str()
        .ok_or_else(|| BiliError::InvalidInput("同步地址缺少主机 IP".into()))?;
    if !is_allowed_lan_host(host) {
        return Err(BiliError::InvalidInput(
            "安全限制：局域网同步仅允许连接本地局域网 IP（192.168.x.x / 10.x.x.x / 172.16-31.x.x）"
                .into(),
        ));
    }

    if parsed.path() == "/" || parsed.path().is_empty() {
        parsed.set_path("/sync");
    }

    let has_auth_param = parsed
        .query_pairs()
        .any(|(k, v)| (k == "token" || k == "code") && !v.is_empty());
    if !has_auth_param {
        if let Some(c) = code.map(str::trim).filter(|s| !s.is_empty()) {
            parsed.query_pairs_mut().append_pair("code", c);
        } else {
            return Err(BiliError::InvalidInput(
                "请同时填写 4 位同步码或完整的扫码链接".into(),
            ));
        }
    }

    Ok(parsed.to_string())
}

/// Pull backup data from either:
/// - a 4-digit pairing code (UDP auto-discovery on LAN),
/// - a scanned QR URL (`http://192.168.x.x:port/?token=...` or `/sync?token=...`),
/// - or a manual `IP:port` + 4-digit code.
pub async fn pull_backup_from_input(
    input: &str,
    code: Option<&str>,
) -> Result<LocalBackupData> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        if let Some(c) = code.map(str::trim).filter(|s| !s.is_empty()) {
            return discover_and_pull_by_code(c).await;
        }
        return Err(BiliError::InvalidInput("请输入 4 位同步码或局域网同步链接".into()));
    }

    // Pure 4-digit code -> UDP LAN auto-discovery
    if trimmed.len() == 4 && trimmed.chars().all(|c| c.is_ascii_digit()) {
        return discover_and_pull_by_code(trimmed).await;
    }

    let url = normalize_sync_url(trimmed, code)?;
    fetch_backup_from_lan_url(&url).await
}

async fn fetch_backup_from_lan_url(url: &str) -> Result<LocalBackupData> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(15))
        .no_proxy()
        .build()
        .map_err(|e| BiliError::Sync(format!("创建请求客户端失败: {e}")))?;

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| BiliError::Sync(format!("连接发送端失败（请确认同一 Wi-Fi 且对方未关闭同步窗口）: {e}")))?;

    if !resp.status().is_success() {
        let msg = resp.text().await.unwrap_or_default();
        return Err(BiliError::Sync(if msg.trim().is_empty() {
            "同步口令无效或已过期".into()
        } else {
            msg
        }));
    }

    let backup: LocalBackupData = resp
        .json()
        .await
        .map_err(|e| BiliError::Sync(format!("解析同步数据失败: {e}")))?;
    Ok(backup)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_lan_sync_code_and_url_validation() {
        let code = generate_four_digit_code();
        assert_eq!(code.len(), 4);
        assert!(code.chars().all(|c| c.is_ascii_digit()));

        assert!(is_allowed_lan_host("192.168.1.10"));
        assert!(is_allowed_lan_host("10.0.0.5"));
        assert!(is_allowed_lan_host("172.16.0.8"));
        assert!(is_allowed_lan_host("127.0.0.1"));
        assert!(!is_allowed_lan_host("8.8.8.8"));
        assert!(!is_allowed_lan_host("evil.example.com"));

        assert_eq!(
            normalize_sync_url("192.168.31.10:54321", Some("4829")).unwrap(),
            "http://192.168.31.10:54321/sync?code=4829"
        );
        assert_eq!(
            normalize_sync_url("http://192.168.31.10:54321/?token=abc123", None).unwrap(),
            "http://192.168.31.10:54321/sync?token=abc123"
        );
        assert!(normalize_sync_url("https://example.com/?token=abc", None).is_err());
        assert!(normalize_sync_url("192.168.31.10:54321", None).is_err());
    }
}
