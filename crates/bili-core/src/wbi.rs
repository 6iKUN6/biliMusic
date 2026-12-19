use md5::{Digest, Md5};
use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};

const MIXIN_KEY_ENC_TAB: [usize; 64] = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29,
    28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25,
    54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

/// Extract filename stem from WBI image URL, e.g.
/// "https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png" -> "7cd084941338484aae1ad9425b84077c"
pub fn extract_key_from_url(url: &str) -> String {
    let filename = url.rsplit('/').next().unwrap_or(url);
    filename
        .split('.')
        .next()
        .unwrap_or(filename)
        .to_string()
}

/// Generate the 32-char mixin key from img_key + sub_key.
pub fn get_mixin_key(img_key: &str, sub_key: &str) -> String {
    let raw: Vec<char> = format!("{img_key}{sub_key}").chars().collect();
    MIXIN_KEY_ENC_TAB
        .iter()
        .filter_map(|&idx| raw.get(idx))
        .take(32)
        .collect()
}

/// Sign query parameters with WBI (`wts` + `w_rid`) and return the encoded query string.
pub fn sign_params(
    params: &[(&str, String)],
    img_key: &str,
    sub_key: &str,
    wts_override: Option<u64>,
) -> String {
    let mixin_key = get_mixin_key(img_key, sub_key);
    let wts = wts_override.unwrap_or_else(|| {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0)
    });

    let mut sorted = BTreeMap::new();
    for (k, v) in params {
        let filtered: String = v
            .chars()
            .filter(|c| !matches!(c, '!' | '\'' | '(' | ')' | '*'))
            .collect();
        sorted.insert((*k).to_string(), filtered);
    }
    sorted.insert("wts".to_string(), wts.to_string());

    let query = sorted
        .iter()
        .map(|(k, v)| format!("{}={}", urlencoding::encode(k), urlencoding::encode(v)))
        .collect::<Vec<_>>()
        .join("&");

    let mut hasher = Md5::new();
    hasher.update(format!("{query}{mixin_key}").as_bytes());
    let w_rid = hex::encode(hasher.finalize());

    format!("{query}&w_rid={w_rid}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_wbi_mixin_and_sign() {
        let img_key = extract_key_from_url(
            "https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png",
        );
        let sub_key = extract_key_from_url(
            "https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png",
        );
        assert_eq!(img_key, "7cd084941338484aae1ad9425b84077c");
        assert_eq!(sub_key, "4932caff0ff746eab6f01bf08b70ac45");

        let mixin = get_mixin_key(&img_key, &sub_key);
        assert_eq!(mixin, "ea1db124af3c7062474693fa704f4ff8");

        let signed = sign_params(
            &[("foo", "114".into()), ("bar", "514".into()), ("baz", "1919810".into())],
            &img_key,
            &sub_key,
            Some(1702204169),
        );
        assert_eq!(
            signed,
            "bar=514&baz=1919810&foo=114&wts=1702204169&w_rid=6149fdadf571698ca7e6a567265cd0ee"
        );
    }
}
