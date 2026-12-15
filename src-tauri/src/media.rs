//! Image import into the library's `media/` folder, thumbnails, and the `media://` protocol paths
//! (Phase 5 design §6.2).

use image::{
    codecs::jpeg::JpegEncoder, imageops::FilterType, metadata::Orientation, DynamicImage, ImageDecoder, ImageError, ImageFormat,
    ImageReader,
};
use sha2::{Digest, Sha256};
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

/// Largest file accepted.
pub const MAX_BYTES: u64 = 100 * 1024 * 1024;
/// Longest side of the two thumbnails.
pub const THUMB_SIZES: [u32; 2] = [320, 1600];

pub const ERR_FORMAT: &str = "Not a supported image (JPEG, PNG, WebP or GIF)";
pub const ERR_SIZE: &str = "Larger than 100 MB";
pub const ERR_DAMAGED: &str = "The image file is damaged";

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    pub sha256: String,
    pub ext: String,
    pub mime: String,
    pub width: u32,
    pub height: u32,
    pub bytes: u64,
    pub has_alpha: bool,
}

/// The format by the file's first bytes; names and extensions are never trusted.
fn sniff(data: &[u8]) -> Option<(ImageFormat, &'static str, &'static str)> {
    if data.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some((ImageFormat::Jpeg, "jpg", "image/jpeg"))
    } else if data.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some((ImageFormat::Png, "png", "image/png"))
    } else if data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a") {
        Some((ImageFormat::Gif, "gif", "image/gif"))
    } else if data.len() >= 12 && &data[..4] == b"RIFF" && &data[8..12] == b"WEBP" {
        Some((ImageFormat::WebP, "webp", "image/webp"))
    } else {
        None
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Writes through a `.part` file and a rename, so a crash never leaves half a file under the real name.
/// `same_content`: the name is the content's hash, so a file already there is this file.
fn write_atomic(path: &Path, data: &[u8], same_content: bool) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // Each write gets its own temporary name: the same picture may be imported twice at once.
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let mut part = path.as_os_str().to_owned();
    part.push(format!(".{}-{}.part", std::process::id(), n));
    let part = PathBuf::from(part);
    let result = std::fs::File::create(&part)
        .and_then(|mut f| f.write_all(data).and_then(|_| f.sync_all()))
        .and_then(|_| std::fs::rename(&part, path));
    if result.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    match result {
        // Another import of the same content finished first: the file is already there, complete.
        Err(_) if same_content && path.exists() => Ok(()),
        r => r.map_err(|e| e.to_string()),
    }
}

/// A JPEG must end its last scan with an end-of-image marker. The decoder fills a cut-off file
/// with grey instead of failing; inside scan data 0xFF is always escaped, so 0xFFD9 after the
/// last start-of-scan (0xFFDA) can only be the real end.
fn jpeg_complete(data: &[u8]) -> bool {
    let sos = data.windows(2).rposition(|w| w == [0xFF, 0xDA]);
    let eoi = data.windows(2).rposition(|w| w == [0xFF, 0xD9]);
    matches!((sos, eoi), (Some(s), Some(e)) if e > s)
}

/// Decodes the whole image (so damaged files are caught before anything is written), upright.
fn decode(data: &[u8], format: ImageFormat) -> Result<DynamicImage, String> {
    if format == ImageFormat::Jpeg && !jpeg_complete(data) {
        return Err(ERR_DAMAGED.into());
    }
    let reader = ImageReader::with_format(Cursor::new(data), format);
    let mut decoder = reader.into_decoder().map_err(|_| ERR_DAMAGED.to_string())?;
    let orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(decoder).map_err(|e| match e {
        ImageError::Limits(_) => "The image is too large to open".to_string(),
        _ => ERR_DAMAGED.to_string(),
    })?;
    img.apply_orientation(orientation);
    Ok(img)
}

fn is_transparent(img: &DynamicImage) -> bool {
    img.color().has_alpha() && img.to_rgba8().pixels().any(|p| p.0[3] < 255)
}

fn encode_thumb(img: &DynamicImage, alpha: bool) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    if alpha {
        img.write_to(&mut Cursor::new(&mut out), ImageFormat::Png).map_err(|e| e.to_string())?;
    } else {
        JpegEncoder::new_with_quality(&mut out, 82).encode_image(&img.to_rgb8()).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

pub fn thumb_path(media_dir: &Path, sha: &str, size: u32, alpha: bool) -> PathBuf {
    media_dir.join("thumbs").join(format!("{sha}_{size}.{}", if alpha { "png" } else { "jpg" }))
}

pub fn original_path(media_dir: &Path, sha: &str, ext: &str) -> PathBuf {
    media_dir.join(&sha[..2]).join(format!("{sha}.{ext}"))
}

/// Checks, stores and thumbnails one image. Importing the same bytes again writes nothing.
pub fn import_bytes(media_dir: &Path, data: &[u8]) -> Result<MediaInfo, String> {
    if data.len() as u64 > MAX_BYTES {
        return Err(ERR_SIZE.into());
    }
    let (format, ext, mime) = sniff(data).ok_or_else(|| ERR_FORMAT.to_string())?;
    let img = decode(data, format)?;
    let sha = hex(&Sha256::digest(data));
    let alpha = is_transparent(&img);

    let original = original_path(media_dir, &sha, ext);
    if !original.exists() {
        write_atomic(&original, data, true)?;
    }
    // Largest first, then each smaller one from the previous: much faster than resizing the original twice.
    let mut source = img.clone();
    for size in THUMB_SIZES.iter().rev() {
        if img.width().max(img.height()) <= *size {
            continue; // never upscale: the original serves instead
        }
        let path = thumb_path(media_dir, &sha, *size, alpha);
        source = source.resize(*size, *size, FilterType::Lanczos3);
        if !path.exists() {
            write_atomic(&path, &encode_thumb(&source, alpha)?, true)?;
        }
    }
    Ok(MediaInfo {
        sha256: sha,
        ext: ext.into(),
        mime: mime.into(),
        width: img.width(),
        height: img.height(),
        bytes: data.len() as u64,
        has_alpha: alpha,
    })
}

pub fn import_path(media_dir: &Path, path: &Path) -> Result<MediaInfo, String> {
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err(ERR_FORMAT.into());
    }
    if meta.len() > MAX_BYTES {
        return Err(ERR_SIZE.into());
    }
    let data = std::fs::read(path).map_err(|e| e.to_string())?;
    import_bytes(media_dir, &data)
}

fn is_sha(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// The only paths the `media://` protocol serves: `<ab>/<sha>.<ext>` and `thumbs/<sha>_<size>.<jpg|png>`.
pub fn is_media_path(rel: &str) -> bool {
    if let Some(name) = rel.strip_prefix("thumbs/") {
        let Some((stem, ext)) = name.rsplit_once('.') else { return false };
        let Some((sha, size)) = stem.split_once('_') else { return false };
        return is_sha(sha) && matches!(size, "320" | "1600") && matches!(ext, "jpg" | "png");
    }
    let Some((dir, name)) = rel.split_once('/') else { return false };
    let Some((sha, ext)) = name.rsplit_once('.') else { return false };
    is_sha(sha) && dir == &sha[..2] && matches!(ext, "jpg" | "png" | "webp" | "gif")
}

/// Removes `*.part` files (half-written pictures or thumbnails) older than `max_age` from the media
/// folder: a crash mid-import leaves them behind. Fresh ones may belong to an import running now.
/// Returns how many were removed.
pub fn cleanup_temp(media_dir: &Path, max_age: std::time::Duration) -> usize {
    let Ok(rd) = std::fs::read_dir(media_dir) else { return 0 };
    let now = std::time::SystemTime::now();
    let mut removed = 0;
    for dir in rd.flatten() {
        if !dir.path().is_dir() {
            continue;
        }
        let Ok(files) = std::fs::read_dir(dir.path()) else { continue };
        for f in files.flatten() {
            if !f.file_name().to_string_lossy().ends_with(".part") {
                continue;
            }
            let old = f.metadata().and_then(|m| m.modified()).map(|t| now.duration_since(t).unwrap_or_default() > max_age);
            if old.unwrap_or(false) && std::fs::remove_file(f.path()).is_ok() {
                removed += 1;
            }
        }
    }
    removed
}

/// Original files in the media folder, as `<sha>.<ext>` (thumbnails left out).
pub fn list_files(media_dir: &Path) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    let Ok(rd) = std::fs::read_dir(media_dir) else { return Ok(out) };
    for dir in rd.flatten() {
        let name = dir.file_name().to_string_lossy().into_owned();
        if name.len() != 2 || !dir.path().is_dir() {
            continue;
        }
        for f in std::fs::read_dir(dir.path()).map_err(|e| e.to_string())?.flatten() {
            let file = f.file_name().to_string_lossy().into_owned();
            if is_media_path(&format!("{name}/{file}")) {
                out.push(file);
            }
        }
    }
    out.sort();
    Ok(out)
}

/// Deletes one original and its thumbnails; missing files are fine.
pub fn remove_file(media_dir: &Path, sha: &str, ext: &str) -> Result<(), String> {
    if !is_media_path(&format!("{}/{sha}.{ext}", sha.get(..2).unwrap_or(""))) {
        return Err("Not a media file".into());
    }
    let mut paths = vec![original_path(media_dir, sha, ext)];
    for size in THUMB_SIZES {
        paths.push(thumb_path(media_dir, sha, size, false));
        paths.push(thumb_path(media_dir, sha, size, true));
    }
    for p in paths {
        match std::fs::remove_file(&p) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(())
}

/// Decodes `%XX` escapes (the webview encodes the path it asks for).
pub fn percent_decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let h = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(h, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

// ---- Tauri commands and protocol -------------------------------------------------------------

/// The media file a `media://` URL (as the webview sees it on Windows or elsewhere) points at,
/// or None for anything outside the media whitelist.
pub fn media_rel_from_url(url: &str) -> Option<String> {
    let rest = url
        .strip_prefix("http://media.localhost/")
        .or_else(|| url.strip_prefix("https://media.localhost/"))
        .or_else(|| url.strip_prefix("media://localhost/"))?;
    let rel = percent_decode(rest.split(['?', '#']).next().unwrap_or(""))?;
    is_media_path(&rel).then_some(rel)
}

/// Opens an image file of the library in the system's default viewer.
#[tauri::command]
pub async fn media_open(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let rel = media_rel_from_url(&url).ok_or("Not an image of this library")?;
    let path = media_dir(&app)?.join(rel.replace('/', std::path::MAIN_SEPARATOR_STR));
    if !path.exists() {
        return Err("The original file is missing".into());
    }
    app.opener().open_path(path.to_string_lossy().to_string(), None::<&str>).map_err(|e| e.to_string())
}

fn media_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(crate::fs::resolve_library_dir(app)?.join("media"))
}

/// Raw bytes sent as the invoke body (a Uint8Array), not a JSON number array.
fn raw_body(request: &tauri::ipc::Request<'_>) -> Result<Vec<u8>, String> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(b) => Ok(b.clone()),
        _ => Err("Expected raw bytes".into()),
    }
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn media_import_path(app: tauri::AppHandle, path: String) -> Result<MediaInfo, String> {
    let dir = media_dir(&app)?;
    blocking(move || import_path(&dir, Path::new(&path))).await
}

#[tauri::command]
pub async fn media_import_bytes(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<MediaInfo, String> {
    let dir = media_dir(&app)?;
    let data = raw_body(&request)?;
    blocking(move || import_bytes(&dir, &data)).await
}

#[tauri::command]
pub async fn media_list(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let dir = media_dir(&app)?;
    blocking(move || list_files(&dir)).await
}

#[tauri::command]
pub async fn media_remove(app: tauri::AppHandle, sha256: String, ext: String) -> Result<(), String> {
    let dir = media_dir(&app)?;
    blocking(move || remove_file(&dir, &sha256, &ext)).await
}

/// Writes an export the person chose a place for in the save dialog (path in the `x-path` header).
/// Only a path picked in this session's save dialog is accepted.
#[tauri::command]
pub async fn fs_write_bytes(grants: tauri::State<'_, crate::library::Grants>, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let path = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .and_then(percent_decode)
        .ok_or("Missing x-path header")?;
    grants.check(Path::new(&path))?;
    let data = raw_body(&request)?;
    blocking(move || write_atomic(Path::new(&path), &data, false)).await
}

fn content_type(rel: &str) -> &'static str {
    match rel.rsplit('.').next() {
        Some("jpg") => "image/jpeg",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        _ => "application/octet-stream",
    }
}

/// Serves `media://localhost/<rel>` from the library's media folder, whitelisted paths only.
pub fn serve<R: tauri::Runtime>(
    ctx: tauri::UriSchemeContext<'_, R>,
    request: tauri::http::Request<Vec<u8>>,
    responder: tauri::UriSchemeResponder,
) {
    let app = ctx.app_handle().clone();
    let raw = request.uri().path().trim_start_matches('/').to_string();
    std::thread::spawn(move || {
        let not_found = || tauri::http::Response::builder().status(404).body(Vec::new()).unwrap();
        let response = (|| {
            let rel = percent_decode(&raw)?;
            if !is_media_path(&rel) {
                return None;
            }
            let dir = crate::fs::resolve_library_dir(&app).ok()?.join("media");
            let data = std::fs::read(dir.join(&rel)).ok()?;
            tauri::http::Response::builder()
                .status(200)
                .header("Content-Type", content_type(&rel))
                .header("Access-Control-Allow-Origin", "*")
                .header("Cache-Control", "max-age=31536000, immutable")
                .body(data)
                .ok()
        })()
        .unwrap_or_else(not_found);
        responder.respond(response);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage, Rgba, RgbaImage};

    #[test]
    fn media_urls_map_to_whitelisted_library_files_only() {
        let sha = "a".repeat(64);
        assert_eq!(media_rel_from_url(&format!("http://media.localhost/aa%2F{sha}.jpg")), Some(format!("aa/{sha}.jpg")));
        assert_eq!(media_rel_from_url(&format!("media://localhost/aa%2F{sha}.png?x=1")), Some(format!("aa/{sha}.png")));
        assert_eq!(media_rel_from_url(&format!("http://media.localhost/..%2F..%2F{sha}.jpg")), None);
        assert_eq!(media_rel_from_url("http://media.localhost/%2E%2E%2Flibrary.db"), None);
        assert_eq!(media_rel_from_url(&format!("https://evil.example/aa%2F{sha}.jpg")), None);
        assert_eq!(media_rel_from_url("file:///C:/Windows/system32/calc.exe"), None);
    }

    #[test]
    fn the_same_picture_imported_at_once_from_many_threads_all_succeed() {
        let dir = std::env::temp_dir().join(format!("armory-media-race-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let data = std::sync::Arc::new(jpeg(1800, 1200));
        let handles: Vec<_> = (0..6)
            .map(|_| {
                let (dir, data) = (dir.clone(), data.clone());
                std::thread::spawn(move || import_bytes(&dir, &data))
            })
            .collect();
        let results: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
        let _ = std::fs::remove_dir_all(&dir);
        for r in &results {
            assert!(r.is_ok(), "{:?}", r.as_ref().err());
        }
    }

    fn jpeg(w: u32, h: u32) -> Vec<u8> {
        let img = RgbImage::from_fn(w, h, |x, y| Rgb([(x % 256) as u8, (y % 256) as u8, 90]));
        let mut out = Vec::new();
        JpegEncoder::new_with_quality(&mut out, 90).encode_image(&img).unwrap();
        out
    }

    fn png(w: u32, h: u32, alpha: bool) -> Vec<u8> {
        let img = RgbaImage::from_fn(w, h, |x, _| Rgba([200, 10, 10, if alpha && x < w / 2 { 0 } else { 255 }]));
        let mut out = Cursor::new(Vec::new());
        DynamicImage::ImageRgba8(img).write_to(&mut out, ImageFormat::Png).unwrap();
        out.into_inner()
    }

    /// A JPEG with an EXIF APP1 segment saying "rotate 90° clockwise to view" (orientation 6).
    fn rotated_jpeg(w: u32, h: u32) -> Vec<u8> {
        let plain = jpeg(w, h);
        let mut tiff = vec![b'I', b'I', 42, 0, 8, 0, 0, 0, 1, 0];
        tiff.extend_from_slice(&[0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0]);
        tiff.extend_from_slice(&[0, 0, 0, 0]);
        let mut app1 = b"Exif\0\0".to_vec();
        app1.extend_from_slice(&tiff);
        let len = (app1.len() + 2) as u16;
        let mut out = plain[..2].to_vec();
        out.extend_from_slice(&[0xFF, 0xE1]);
        out.extend_from_slice(&len.to_be_bytes());
        out.extend_from_slice(&app1);
        out.extend_from_slice(&plain[2..]);
        out
    }

    fn files(dir: &Path) -> Vec<String> {
        let mut out = Vec::new();
        for e in walk(dir) {
            out.push(e.strip_prefix(dir).unwrap().to_string_lossy().replace('\\', "/"));
        }
        out.sort();
        out
    }

    fn walk(dir: &Path) -> Vec<std::path::PathBuf> {
        let mut out = Vec::new();
        if let Ok(rd) = std::fs::read_dir(dir) {
            for e in rd.flatten() {
                let p = e.path();
                if p.is_dir() {
                    out.extend(walk(&p));
                } else {
                    out.push(p);
                }
            }
        }
        out
    }

    fn dims(path: &Path) -> (u32, u32) {
        let img = image::open(path).unwrap();
        (img.width(), img.height())
    }

    #[test]
    fn sniffs_by_content_and_names_by_hash() {
        let dir = tempfile::tempdir().unwrap();
        let bytes = png(40, 20, false);
        // PNG bytes behind a .jpg name are still a PNG.
        let src = dir.path().join("photo.jpg");
        std::fs::write(&src, &bytes).unwrap();
        let media = dir.path().join("media");
        let info = import_path(&media, &src).unwrap();
        assert_eq!(info.ext, "png");
        assert_eq!(info.mime, "image/png");
        assert_eq!((info.width, info.height, info.bytes, info.has_alpha), (40, 20, bytes.len() as u64, false));
        assert_eq!(info.sha256.len(), 64);
        let sha = &info.sha256;
        assert_eq!(files(&media), vec![format!("{}/{}.png", &sha[..2], sha)]);
    }

    #[test]
    fn refuses_svg_empty_and_truncated_files_and_leaves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let media = dir.path().join("media");
        let svg = br#"<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>"#;
        assert_eq!(import_bytes(&media, svg).unwrap_err(), ERR_FORMAT);
        assert_eq!(import_bytes(&media, b"").unwrap_err(), ERR_FORMAT);
        let full = jpeg(300, 200);
        assert_eq!(import_bytes(&media, &full[..full.len() / 3]).unwrap_err(), ERR_DAMAGED);
        assert_eq!(import_bytes(&media, &full[..full.len() - 2]).unwrap_err(), ERR_DAMAGED);
        let p = png(300, 200, false);
        assert_eq!(import_bytes(&media, &p[..p.len() / 2]).unwrap_err(), ERR_DAMAGED);
        assert!(files(&media).is_empty());
    }

    #[test]
    fn removes_temporary_files_a_crash_left_behind_but_not_fresh_ones() {
        let dir = tempfile::tempdir().unwrap();
        let media = dir.path().join("media");
        let sha = "ab".repeat(32);
        for sub in ["ab", "thumbs"] {
            std::fs::create_dir_all(media.join(sub)).unwrap();
        }
        let old = [media.join(format!("ab/{sha}.jpg.123-0.part")), media.join(format!("thumbs/{sha}_320.jpg.123-1.part"))];
        let fresh = media.join(format!("ab/{sha}.png.456-0.part"));
        let keep = media.join(format!("ab/{sha}.jpg"));
        let two_hours_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(2 * 3600);
        for p in &old {
            std::fs::File::create(p).unwrap().set_modified(two_hours_ago).unwrap();
        }
        std::fs::write(&fresh, b"x").unwrap();
        std::fs::File::create(&keep).unwrap().set_modified(two_hours_ago).unwrap();
        assert_eq!(cleanup_temp(&media, std::time::Duration::from_secs(3600)), 2);
        assert!(old.iter().all(|p| !p.exists()));
        assert!(fresh.exists() && keep.exists());
        assert_eq!(cleanup_temp(&dir.path().join("missing"), std::time::Duration::from_secs(3600)), 0);
    }

    #[test]
    fn refuses_files_over_the_limit_before_reading_them() {
        let dir = tempfile::tempdir().unwrap();
        let big = dir.path().join("big.jpg");
        let f = std::fs::File::create(&big).unwrap();
        f.set_len(MAX_BYTES + 1).unwrap();
        assert_eq!(import_path(&dir.path().join("media"), &big).unwrap_err(), ERR_SIZE);
    }

    #[test]
    fn a_second_import_of_the_same_bytes_writes_nothing_new() {
        let dir = tempfile::tempdir().unwrap();
        let media = dir.path().join("media");
        let bytes = jpeg(400, 300);
        let a = import_bytes(&media, &bytes).unwrap();
        let before = files(&media);
        let stamp = std::fs::metadata(walk(&media)[0].clone()).unwrap().modified().unwrap();
        let b = import_bytes(&media, &bytes).unwrap();
        assert_eq!(a, b);
        assert_eq!(files(&media), before);
        assert_eq!(std::fs::metadata(walk(&media)[0].clone()).unwrap().modified().unwrap(), stamp);
    }

    #[test]
    fn thumbnails_by_longest_side_without_upscaling() {
        let dir = tempfile::tempdir().unwrap();
        let media = dir.path().join("media");
        let info = import_bytes(&media, &jpeg(4000, 3000)).unwrap();
        let t = media.join("thumbs");
        assert_eq!(dims(&t.join(format!("{}_320.jpg", info.sha256))), (320, 240));
        assert_eq!(dims(&t.join(format!("{}_1600.jpg", info.sha256))), (1600, 1200));

        let small = import_bytes(&media, &jpeg(200, 100)).unwrap();
        assert!(!t.join(format!("{}_320.jpg", small.sha256)).exists());
        assert!(!t.join(format!("{}_1600.jpg", small.sha256)).exists());

        let mid = import_bytes(&media, &jpeg(800, 400)).unwrap();
        assert_eq!(dims(&t.join(format!("{}_320.jpg", mid.sha256))), (320, 160));
        assert!(!t.join(format!("{}_1600.jpg", mid.sha256)).exists());
    }

    #[test]
    fn exif_rotation_gives_upright_size_and_thumbnails() {
        let dir = tempfile::tempdir().unwrap();
        let media = dir.path().join("media");
        let info = import_bytes(&media, &rotated_jpeg(800, 400)).unwrap();
        assert_eq!((info.width, info.height), (400, 800));
        assert_eq!(dims(&media.join("thumbs").join(format!("{}_320.jpg", info.sha256))), (160, 320));
    }

    #[test]
    fn transparent_png_gets_png_thumbnails() {
        let dir = tempfile::tempdir().unwrap();
        let media = dir.path().join("media");
        let info = import_bytes(&media, &png(700, 350, true)).unwrap();
        assert!(info.has_alpha);
        assert!(media.join("thumbs").join(format!("{}_320.png", info.sha256)).exists());
        let opaque = import_bytes(&media, &png(700, 350, false)).unwrap();
        assert!(!opaque.has_alpha);
        assert!(media.join("thumbs").join(format!("{}_320.jpg", opaque.sha256)).exists());
    }

    #[test]
    fn protocol_paths_are_whitelisted() {
        let sha = "ab".repeat(32);
        assert!(is_media_path(&format!("ab/{sha}.jpg")));
        assert!(is_media_path(&format!("thumbs/{sha}_320.jpg")));
        assert!(is_media_path(&format!("thumbs/{sha}_1600.png")));
        assert!(!is_media_path(&format!("cd/{sha}.jpg")));
        assert!(!is_media_path("../x"));
        assert!(!is_media_path(&format!("../{sha}.jpg")));
        assert!(!is_media_path("C:/x"));
        assert!(!is_media_path("a\\b"));
        assert!(!is_media_path(&format!("ab/{sha}.svg")));
        assert!(!is_media_path(&format!("thumbs/{sha}_999.jpg")));
    }
}
