use crate::error::{BiliError, Result};
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

const GITHUB_LATEST_RELEASE_API: &str =
    "https://api.github.com/repos/6iKUN6/biliMusic/releases/latest";
const WEB_UPDATES_MANIFEST_URL: &str =
    "https://raw.githubusercontent.com/6iKUN6/biliMusic/web-updates/update.json";
const ALLOWED_BUNDLE_PREFIXES: &[&str] = &[
    "https://raw.githubusercontent.com/6iKUN6/biliMusic/web-updates/",
    "https://github.com/6iKUN6/biliMusic/releases/download/",
    "https://objects.githubusercontent.com/",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppVersionInfo {
    pub native_version: String,
    pub web_version: String,
    pub is_hot_updated: bool,
    pub platform: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub has_update: bool,
    /// `"none"` | `"web"` (in-app hot update) | `"native"` (full installer required)
    pub update_kind: String,
    pub current_version: String,
    pub native_version: String,
    pub latest_version: String,
    pub min_native_version: Option<String>,
    pub notes: String,
    pub release_url: String,
    pub web_bundle_url: Option<String>,
    pub web_bundle_sha256: Option<String>,
    pub web_bundle_size: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ActiveWebUpdate {
    version: String,
    min_native_version: String,
    dir_name: String,
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: String,
    body: Option<String>,
    assets: Vec<GithubAsset>,
}

#[derive(Debug, Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateManifest {
    version: String,
    min_native_version: String,
    notes: Option<String>,
    release_url: Option<String>,
    web_bundle: Option<WebBundleInfo>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WebBundleInfo {
    url: String,
    sha256: String,
    size: Option<u64>,
}

#[derive(Clone)]
pub struct WebUpdater {
    updates_dir: PathBuf,
    native_version: String,
    http: reqwest::Client,
}

impl WebUpdater {
    pub fn new(data_dir: &Path, native_version: impl Into<String>) -> Result<Self> {
        let native_version = normalize_version(&native_version.into());
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .user_agent(format!("BiliMusic-Updater/{native_version}"))
            .build()?;

        Ok(Self {
            updates_dir: data_dir.join("web_updates"),
            native_version,
            http,
        })
    }

    pub fn native_version(&self) -> &str {
        &self.native_version
    }

    fn active_state_path(&self) -> PathBuf {
        self.updates_dir.join("active.json")
    }

    /// Returns `(version, root_dir)` if a valid, compatible hot-updated web bundle is active.
    /// Automatically cleans up stale hot-updates when the user upgrades to a newer native binary.
    pub fn resolve_active_web_root(&self) -> Option<(String, PathBuf)> {
        let raw = std::fs::read_to_string(self.active_state_path()).ok()?;
        let state: ActiveWebUpdate = serde_json::from_str(&raw).ok()?;

        let is_newer_than_native =
            compare_versions(&state.version, &self.native_version) == Ordering::Greater;
        let is_native_compatible =
            compare_versions(&self.native_version, &state.min_native_version) != Ordering::Less;

        if !is_newer_than_native || !is_native_compatible {
            let _ = std::fs::remove_file(self.active_state_path());
            return None;
        }

        let dir = self.updates_dir.join(&state.dir_name);
        if dir.join("index.html").is_file() {
            Some((state.version, dir))
        } else {
            let _ = std::fs::remove_file(self.active_state_path());
            None
        }
    }

    pub fn get_version_info(&self, platform: &str) -> AppVersionInfo {
        if let Some((web_version, _)) = self.resolve_active_web_root() {
            AppVersionInfo {
                native_version: self.native_version.clone(),
                web_version,
                is_hot_updated: true,
                platform: platform.to_string(),
            }
        } else {
            AppVersionInfo {
                native_version: self.native_version.clone(),
                web_version: self.native_version.clone(),
                is_hot_updated: false,
                platform: platform.to_string(),
            }
        }
    }

    async fn fetch_web_updates_manifest(&self) -> Option<UpdateManifest> {
        let resp = self.http.get(WEB_UPDATES_MANIFEST_URL).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        resp.json::<UpdateManifest>().await.ok()
    }

    pub async fn check_for_update(&self) -> Result<UpdateCheckResult> {
        let current_version = self
            .resolve_active_web_root()
            .map(|(v, _)| v)
            .unwrap_or_else(|| self.native_version.clone());

        // Check both official GitHub Releases (full installers) and the dedicated `web-updates` branch (hotfixes) in parallel
        let (release_res, web_manifest_opt) = tokio::join!(
            self.http
                .get(GITHUB_LATEST_RELEASE_API)
                .header("Accept", "application/vnd.github+json")
                .send(),
            self.fetch_web_updates_manifest()
        );

        let mut best_web_candidate: Option<UpdateCheckResult> = None;
        if let Some(manifest) = web_manifest_opt {
            let latest = normalize_version(&manifest.version);
            let min_native = normalize_version(&manifest.min_native_version);
            let is_newer = compare_versions(&latest, &current_version) == Ordering::Greater;
            let native_ok = compare_versions(&self.native_version, &min_native) != Ordering::Less;
            if is_newer && native_ok {
                if let Some(bundle) = manifest.web_bundle {
                    best_web_candidate = Some(UpdateCheckResult {
                        has_update: true,
                        update_kind: "web".to_string(),
                        current_version: current_version.clone(),
                        native_version: self.native_version.clone(),
                        latest_version: latest,
                        min_native_version: Some(min_native),
                        notes: manifest
                            .notes
                            .filter(|s| !s.trim().is_empty())
                            .unwrap_or_else(|| "前端体验优化与问题修复".to_string()),
                        release_url: manifest
                            .release_url
                            .unwrap_or_else(|| "https://github.com/6iKUN6/biliMusic/releases".to_string()),
                        web_bundle_url: Some(bundle.url),
                        web_bundle_sha256: Some(bundle.sha256),
                        web_bundle_size: bundle.size,
                    });
                }
            }
        }

        let resp = match release_res {
            Ok(r) if r.status().is_success() => r,
            _ => {
                if let Some(web_upd) = best_web_candidate {
                    return Ok(web_upd);
                }
                return Err(BiliError::Api {
                    code: 502,
                    message: "无法连接 GitHub 检查更新，请稍后重试".to_string(),
                });
            }
        };

        let release: GithubRelease = resp.json().await?;
        let fallback_latest = normalize_version(&release.tag_name);
        let fallback_notes = release.body.unwrap_or_default().trim().to_string();

        // If `web-updates` branch has a compatible hotfix that is >= latest full release, prefer it
        if let Some(ref web_upd) = best_web_candidate {
            if compare_versions(&web_upd.latest_version, &fallback_latest) != Ordering::Less {
                return Ok(web_upd.clone());
            }
        }

        if let Some(manifest_asset) = release.assets.iter().find(|a| a.name == "update.json") {
            if let Ok(manifest_resp) = self
                .http
                .get(&manifest_asset.browser_download_url)
                .send()
                .await
            {
                if manifest_resp.status().is_success() {
                    if let Ok(manifest) = manifest_resp.json::<UpdateManifest>().await {
                        let latest = normalize_version(&manifest.version);
                        let min_native = normalize_version(&manifest.min_native_version);
                        let has_update =
                            compare_versions(&latest, &current_version) == Ordering::Greater;
                        let native_ok =
                            compare_versions(&self.native_version, &min_native) != Ordering::Less;

                        let (update_kind, bundle_url, bundle_sha, bundle_size) = if !has_update {
                            ("none".to_string(), None, None, None)
                        } else if native_ok {
                            if let Some(bundle) = manifest.web_bundle {
                                (
                                    "web".to_string(),
                                    Some(bundle.url),
                                    Some(bundle.sha256),
                                    bundle.size,
                                )
                            } else {
                                ("native".to_string(), None, None, None)
                            }
                        } else {
                            ("native".to_string(), None, None, None)
                        };

                        return Ok(UpdateCheckResult {
                            has_update,
                            update_kind,
                            current_version,
                            native_version: self.native_version.clone(),
                            latest_version: latest,
                            min_native_version: Some(min_native),
                            notes: manifest
                                .notes
                                .filter(|s| !s.trim().is_empty())
                                .unwrap_or(fallback_notes),
                            release_url: manifest.release_url.unwrap_or(release.html_url),
                            web_bundle_url: bundle_url,
                            web_bundle_sha256: bundle_sha,
                            web_bundle_size: bundle_size,
                        });
                    }
                }
            }
        }

        let has_update = compare_versions(&fallback_latest, &current_version) == Ordering::Greater;
        Ok(UpdateCheckResult {
            has_update,
            update_kind: if has_update {
                "native".to_string()
            } else {
                "none".to_string()
            },
            current_version,
            native_version: self.native_version.clone(),
            latest_version: fallback_latest,
            min_native_version: None,
            notes: fallback_notes,
            release_url: release.html_url,
            web_bundle_url: None,
            web_bundle_sha256: None,
            web_bundle_size: None,
        })
    }

    pub async fn download_and_install_web_update(
        &self,
        url: &str,
        expected_sha256: &str,
        version: &str,
        min_native_version: &str,
    ) -> Result<PathBuf> {
        if !ALLOWED_BUNDLE_PREFIXES
            .iter()
            .any(|prefix| url.starts_with(prefix))
        {
            return Err(BiliError::InvalidInput(
                "Untrusted web update bundle URL".to_string(),
            ));
        }

        let norm_ver = normalize_version(version);
        let norm_min = normalize_version(min_native_version);
        if compare_versions(&self.native_version, &norm_min) == Ordering::Less {
            return Err(BiliError::InvalidInput(format!(
                "当前基座版本 v{} 低于最低要求 v{}，请下载完整安装包升级",
                self.native_version, norm_min
            )));
        }

        let resp = self.http.get(url).send().await?;
        if !resp.status().is_success() {
            return Err(BiliError::Api {
                code: resp.status().as_u16() as i64,
                message: format!("下载热更新包失败 (HTTP {})", resp.status()),
            });
        }

        let bytes = resp.bytes().await?;
        let actual_sha = hex::encode(Sha256::digest(&bytes));
        if !actual_sha.eq_ignore_ascii_case(expected_sha256.trim()) {
            return Err(BiliError::InvalidInput(format!(
                "热更新包 SHA-256 校验失败 (expected {}, got {})",
                expected_sha256.trim(),
                actual_sha
            )));
        }

        std::fs::create_dir_all(&self.updates_dir)?;
        let safe_dir_name = sanitize_dir_name(&norm_ver);
        let staging_dir = self.updates_dir.join(format!(".staging-{safe_dir_name}"));
        let target_dir = self.updates_dir.join(&safe_dir_name);

        if staging_dir.exists() {
            let _ = std::fs::remove_dir_all(&staging_dir);
        }
        std::fs::create_dir_all(&staging_dir)?;

        extract_tar_gz_safe(&bytes, &staging_dir)?;

        if !staging_dir.join("index.html").is_file() {
            let _ = std::fs::remove_dir_all(&staging_dir);
            return Err(BiliError::InvalidInput(
                "热更新包缺少 index.html，已中止安装".to_string(),
            ));
        }

        if target_dir.exists() {
            let _ = std::fs::remove_dir_all(&target_dir);
        }
        std::fs::rename(&staging_dir, &target_dir)?;

        let active = ActiveWebUpdate {
            version: norm_ver,
            min_native_version: norm_min,
            dir_name: safe_dir_name.clone(),
        };
        std::fs::write(
            self.active_state_path(),
            serde_json::to_string_pretty(&active)?,
        )?;

        // Clean up older extracted bundle directories
        if let Ok(entries) = std::fs::read_dir(&self.updates_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                        if name != safe_dir_name {
                            let _ = std::fs::remove_dir_all(&path);
                        }
                    }
                }
            }
        }

        Ok(target_dir)
    }

    pub fn rollback_web_update(&self) -> Result<()> {
        if self.active_state_path().exists() {
            std::fs::remove_file(self.active_state_path())?;
        }
        Ok(())
    }
}

pub fn normalize_version(v: &str) -> String {
    v.trim().trim_start_matches(['v', 'V']).to_string()
}

pub fn compare_versions(a: &str, b: &str) -> Ordering {
    let parse = |s: &str| -> (Vec<u64>, Option<String>) {
        let clean = normalize_version(s);
        let mut parts = clean.splitn(2, '-');
        let core = parts.next().unwrap_or("");
        let pre = parts.next().map(|p| p.to_string());
        let nums = core
            .split('.')
            .map(|seg| seg.parse::<u64>().unwrap_or(0))
            .collect::<Vec<_>>();
        (nums, pre)
    };

    let (an, ap) = parse(a);
    let (bn, bp) = parse(b);
    let max_len = an.len().max(bn.len());
    for i in 0..max_len {
        let av = an.get(i).copied().unwrap_or(0);
        let bv = bn.get(i).copied().unwrap_or(0);
        match av.cmp(&bv) {
            Ordering::Equal => continue,
            non_eq => return non_eq,
        }
    }

    match (ap, bp) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(a_pre), Some(b_pre)) => a_pre.cmp(&b_pre),
    }
}

fn sanitize_dir_name(ver: &str) -> String {
    ver.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

fn sanitize_relative_path(raw: &str) -> Result<PathBuf> {
    let trimmed = raw.trim_start_matches("./");
    let mut clean = PathBuf::new();
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(BiliError::InvalidInput(format!(
                    "Unsafe path in update archive: {raw}"
                )));
            }
        }
    }
    Ok(clean)
}

fn parse_octal_size(field: &[u8]) -> u64 {
    let s = std::str::from_utf8(field)
        .unwrap_or("")
        .trim_matches(|c: char| c == '\0' || c.is_ascii_whitespace());
    u64::from_str_radix(s, 8).unwrap_or(0)
}

fn parse_cstr(field: &[u8]) -> String {
    let end = field.iter().position(|&b| b == 0).unwrap_or(field.len());
    String::from_utf8_lossy(&field[..end]).to_string()
}

/// Zero-dependency, path-traversal-safe POSIX USTAR `.tar.gz` extractor.
pub fn extract_tar_gz_safe(gz_bytes: &[u8], dest: &Path) -> Result<()> {
    let mut decoder = GzDecoder::new(gz_bytes);
    let mut header = [0u8; 512];
    let mut next_long_name: Option<String> = None;

    loop {
        let mut read_total = 0;
        while read_total < 512 {
            let n = decoder.read(&mut header[read_total..])?;
            if n == 0 {
                break;
            }
            read_total += n;
        }
        if read_total < 512 || header.iter().all(|&b| b == 0) {
            break;
        }

        let size = parse_octal_size(&header[124..136]);
        let typeflag = header[156];
        let name_raw = parse_cstr(&header[0..100]);
        let prefix_raw = parse_cstr(&header[345..500]);
        let full_name = if let Some(long) = next_long_name.take() {
            long
        } else if !prefix_raw.is_empty() {
            format!("{prefix_raw}/{name_raw}")
        } else {
            name_raw
        };

        let mut payload = vec![0u8; size as usize];
        if size > 0 {
            decoder.read_exact(&mut payload)?;
        }
        let rem = (size % 512) as usize;
        if rem != 0 {
            let mut pad = vec![0u8; 512 - rem];
            decoder.read_exact(&mut pad)?;
        }

        match typeflag {
            // GNU LongLink path extension
            b'L' => {
                next_long_name = Some(parse_cstr(&payload));
            }
            // PAX extended header (extract `path=...` if present)
            b'x' | b'g' => {
                if let Ok(text) = std::str::from_utf8(&payload) {
                    for line in text.lines() {
                        if let Some((_, kv)) = line.split_once(' ') {
                            if let Some(p) = kv.strip_prefix("path=") {
                                next_long_name = Some(p.to_string());
                            }
                        }
                    }
                }
            }
            // Directory
            b'5' => {
                let rel = sanitize_relative_path(&full_name)?;
                if !rel.as_os_str().is_empty() {
                    std::fs::create_dir_all(dest.join(rel))?;
                }
            }
            // Regular file
            0 | b'0' => {
                let rel = sanitize_relative_path(&full_name)?;
                if !rel.as_os_str().is_empty() {
                    let target = dest.join(rel);
                    if let Some(parent) = target.parent() {
                        std::fs::create_dir_all(parent)?;
                    }
                    std::fs::write(&target, &payload)?;
                }
            }
            // Ignore symlinks / hardlinks / special nodes for security
            _ => {}
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::GzEncoder;
    use flate2::Compression;
    use std::io::Write;

    #[test]
    fn test_version_comparison() {
        assert_eq!(compare_versions("0.1.1", "0.1.0"), Ordering::Greater);
        assert_eq!(compare_versions("v0.2.0", "0.1.9"), Ordering::Greater);
        assert_eq!(compare_versions("0.1.0", "v0.1.0"), Ordering::Equal);
        assert_eq!(compare_versions("0.1.0-beta.1", "0.1.0"), Ordering::Less);
        assert_eq!(compare_versions("1.0.0", "0.99.99"), Ordering::Greater);
    }

    #[test]
    fn test_extract_tar_gz_safe_and_reject_traversal() {
        fn tar_entry(name: &str, data: &[u8]) -> Vec<u8> {
            let mut hdr = [0u8; 512];
            hdr[..name.len()].copy_from_slice(name.as_bytes());
            let size_oct = format!("{:011o}\0", data.len());
            hdr[124..136].copy_from_slice(size_oct.as_bytes());
            hdr[156] = b'0';
            hdr[257..263].copy_from_slice(b"ustar\0");
            let mut out = hdr.to_vec();
            out.extend_from_slice(data);
            let rem = data.len() % 512;
            if rem != 0 {
                out.extend_from_slice(&vec![0u8; 512 - rem]);
            }
            out
        }

        let mut tar = Vec::new();
        tar.extend_from_slice(&tar_entry("index.html", b"<h1>BiliMusic</h1>"));
        tar.extend_from_slice(&tar_entry("assets/app.js", b"console.log('ok');"));
        tar.extend_from_slice(&[0u8; 1024]);

        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(&tar).unwrap();
        let gz = encoder.finish().unwrap();

        let tmp = std::env::temp_dir().join(format!("bm-updater-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        extract_tar_gz_safe(&gz, &tmp).unwrap();

        assert_eq!(
            std::fs::read_to_string(tmp.join("index.html")).unwrap(),
            "<h1>BiliMusic</h1>"
        );
        assert_eq!(
            std::fs::read_to_string(tmp.join("assets/app.js")).unwrap(),
            "console.log('ok');"
        );
        let _ = std::fs::remove_dir_all(&tmp);

        // Path traversal must be rejected
        assert!(sanitize_relative_path("../evil.txt").is_err());
        assert!(sanitize_relative_path("/etc/passwd").is_err());
    }
}
