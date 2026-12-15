//! The app's only way online: reads from Wikipedia, Wikidata and Commons for the import
//! (Phase 6 Round C design §3, §11.1). Every other host is refused before a request is made.

use std::io::Read;
use std::path::Path;
use std::sync::OnceLock;
use std::time::Duration;

/// Largest response accepted (pictures are fetched at 2560 px, well under this).
const MAX_BYTES: u64 = 25 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(20);

/// Hosts the import may read from. Exact matches only. Wikimedia serves scaled pictures from thumb.wikimedia.org.
pub const ALLOWED_HOSTS: [&str; 5] =
    ["en.wikipedia.org", "www.wikidata.org", "commons.wikimedia.org", "upload.wikimedia.org", "thumb.wikimedia.org"];

/// True for an HTTPS URL on one of the allowed hosts.
pub fn allowed(url: &str) -> bool {
    match reqwest::Url::parse(url) {
        Ok(u) => u.scheme() == "https" && u.host_str().is_some_and(|h| ALLOWED_HOSTS.contains(&h)),
        Err(_) => false,
    }
}

/// Fixture mode (debug builds, `ARMORY_WEB_FIXTURES`): answers from `<dir>/index.json`, which maps URLs to files.
pub fn fixture_lookup(dir: &Path, url: &str) -> Result<Vec<u8>, String> {
    let index = std::fs::read_to_string(dir.join("index.json")).map_err(|e| format!("offline: no fixture index ({e})"))?;
    let map: serde_json::Map<String, serde_json::Value> =
        serde_json::from_str(&index).map_err(|e| format!("offline: bad fixture index ({e})"))?;
    let file = map.get(url).and_then(|v| v.as_str()).ok_or_else(|| format!("offline: not in fixtures: {url}"))?;
    std::fs::read(dir.join(file)).map_err(|e| format!("offline: fixture missing ({e})"))
}

fn fixtures_dir() -> Option<std::path::PathBuf> {
    if !cfg!(debug_assertions) {
        return None;
    }
    std::env::var("ARMORY_WEB_FIXTURES").ok().filter(|v| !v.trim().is_empty()).map(Into::into)
}

fn client() -> Result<&'static reqwest::blocking::Client, String> {
    static CLIENT: OnceLock<Result<reqwest::blocking::Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::blocking::Client::builder()
                .user_agent(format!(
                    "ArmoryCodex/{} (personal desktop app; https://github.com/Freezblue1/ArmaVault)",
                    env!("CARGO_PKG_VERSION")
                ))
                .timeout(TIMEOUT)
                .redirect(reqwest::redirect::Policy::custom(|attempt| {
                    if attempt.previous().len() > 5 || !allowed(attempt.url().as_str()) {
                        attempt.stop()
                    } else {
                        attempt.follow()
                    }
                }))
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// One GET, retried once after `Retry-After` when Wikimedia asks to slow down (429 or maxlag).
fn fetch(url: &str) -> Result<Vec<u8>, String> {
    if !allowed(url) {
        return Err(format!("refused: {url}"));
    }
    if let Some(dir) = fixtures_dir() {
        return fixture_lookup(&dir, url);
    }
    for attempt in 0..2 {
        let resp = client()?.get(url).send().map_err(|e| format!("offline: {e}"))?;
        if !allowed(resp.url().as_str()) {
            return Err(format!("refused: {}", resp.url()));
        }
        let status = resp.status();
        let wait = resp
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.trim().parse::<u64>().ok())
            .unwrap_or(5)
            .min(30);
        let maxlag = resp.headers().get("x-database-lag").is_some();
        if (status.as_u16() == 429 || maxlag) && attempt == 0 {
            std::thread::sleep(Duration::from_secs(wait));
            continue;
        }
        if status.as_u16() == 404 {
            return Err(format!("not_found: {url}"));
        }
        if !status.is_success() {
            return Err(format!("http {}: {url}", status.as_u16()));
        }
        if resp.content_length().is_some_and(|n| n > MAX_BYTES) {
            return Err(format!("too_large: {url}"));
        }
        let mut body = Vec::new();
        resp.take(MAX_BYTES + 1).read_to_end(&mut body).map_err(|e| format!("offline: {e}"))?;
        if body.len() as u64 > MAX_BYTES {
            return Err(format!("too_large: {url}"));
        }
        return Ok(body);
    }
    Err(format!("http 429: {url}"))
}

/// Reads one URL for the Wikipedia import. The body comes back as raw bytes.
#[tauri::command]
pub async fn web_get(url: String) -> Result<tauri::ipc::Response, String> {
    let body = tauri::async_runtime::spawn_blocking(move || fetch(&url)).await.map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(body))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_https_on_the_five_hosts() {
        assert!(allowed("https://en.wikipedia.org/w/api.php?x=1"));
        assert!(allowed("https://www.wikidata.org/wiki/Special:EntityData/Q1.json"));
        assert!(allowed("https://upload.wikimedia.org/a.jpg"));
        assert!(allowed("https://thumb.wikimedia.org/wikipedia/commons/thumb/4/44/A.jpg/250px-A.jpg"));
        assert!(!allowed("http://en.wikipedia.org/w/api.php"));
        assert!(!allowed("https://evil.example/"));
        assert!(!allowed("https://en.wikipedia.org.evil.example/"));
        assert!(!allowed("https://de.wikipedia.org/"));
        assert!(!allowed("not a url"));
    }

    #[test]
    fn fixture_lookup_reads_mapped_files_and_refuses_others() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("index.json"), r#"{"https://en.wikipedia.org/a":"a.json"}"#).unwrap();
        std::fs::write(dir.path().join("a.json"), b"{\"ok\":1}").unwrap();
        assert_eq!(fixture_lookup(dir.path(), "https://en.wikipedia.org/a").unwrap(), b"{\"ok\":1}");
        let err = fixture_lookup(dir.path(), "https://en.wikipedia.org/b").unwrap_err();
        assert!(err.starts_with("offline:"), "{err}");
    }
}
