use image::GenericImageView;
use ocrs::{ImageSource, OcrEngine, OcrEngineParams};
use rten::Model;
use serde::Serialize;
use std::net::IpAddr;
use std::path::{Path, PathBuf};

const MAX_REMOTE_BYTES: usize = 8 * 1024 * 1024;
const MAX_IMAGE_BYTES: usize = 6 * 1024 * 1024;
const MAX_TEXT_CHARS: usize = 2_000_000;
const OCRS_DETECTION_URL: &str = "https://ocrs-models.s3-accelerate.amazonaws.com/text-detection.onnx";
const OCRS_RECOGNITION_URL: &str = "https://ocrs-models.s3-accelerate.amazonaws.com/text-recognition.onnx";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OcrDocument {
    final_url: String,
    lines: Vec<String>,
    text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RemoteDocument {
    status: u16,
    final_url: String,
    content_type: String,
    kind: String,
    body: String,
}

fn validate_remote_url(raw: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(raw).map_err(|e| format!("invalid URL: {e}"))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("only http and https URLs are allowed".into());
    }
    let host = url.host_str().ok_or("URL has no host")?.to_ascii_lowercase();
    if host == "localhost" || host.ends_with(".local") || host.ends_with(".internal") {
        return Err("local hosts are not allowed".into());
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        let blocked = match ip {
            IpAddr::V4(v4) => v4.is_private() || v4.is_loopback() || v4.is_link_local() || v4.is_unspecified() || v4.is_broadcast(),
            IpAddr::V6(v6) => v6.is_loopback() || v6.is_unspecified() || v6.is_unique_local() || v6.is_unicast_link_local(),
        };
        if blocked { return Err("private network addresses are not allowed".into()); }
    }
    Ok(url)
}

#[tauri::command]
async fn web_fetch(url: String) -> Result<RemoteDocument, String> {
    fetch_remote_document(&url).await
}

async fn fetch_remote_document(url: &str) -> Result<RemoteDocument, String> {
    let target = validate_remote_url(url)?;
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::limited(5))
        .user_agent("Mozilla/5.0 (compatible; SpoonsAndForks/2.0 nutrition lookup)")
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .get(target)
        .header(reqwest::header::ACCEPT, "text/html,application/xhtml+xml,application/pdf,application/json;q=0.9,*/*;q=0.5")
        .send()
        .await
        .map_err(|e| format!("request failed: {e}"))?;
    let final_url = validate_remote_url(response.url().as_str())?;
    let status = response.status().as_u16();
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if response.content_length().is_some_and(|n| n > MAX_REMOTE_BYTES as u64) {
        return Err("remote document is too large".into());
    }
    let bytes = response.bytes().await.map_err(|e| format!("failed to read response: {e}"))?;
    if bytes.len() > MAX_REMOTE_BYTES {
        return Err("remote document is too large".into());
    }
    let is_pdf = content_type.contains("pdf") || bytes.starts_with(b"%PDF-");
    if is_pdf {
        let data = bytes.to_vec();
        let text = tauri::async_runtime::spawn_blocking(move || pdf_extract::extract_text_from_mem(&data))
            .await
            .map_err(|e| format!("PDF extraction failed: {e}"))?
            .map_err(|e| format!("PDF extraction failed: {e}"))?;
        return Ok(RemoteDocument {
            status,
            final_url: final_url.to_string(),
            content_type: if content_type.is_empty() { "application/pdf".into() } else { content_type },
            kind: "pdf".into(),
            body: text.chars().take(MAX_TEXT_CHARS).collect(),
        });
    }
    let is_text = content_type.contains("text")
        || content_type.contains("html")
        || content_type.contains("xml")
        || content_type.contains("json")
        || content_type.contains("javascript")
        || content_type.contains("ecmascript");
    if !is_text {
        return Ok(RemoteDocument {
            status,
            final_url: final_url.to_string(),
            content_type,
            kind: "binary".into(),
            body: String::new(),
        });
    }
    let text = String::from_utf8_lossy(&bytes);
    let kind = if content_type.contains("html")
        || text.trim_start().to_ascii_lowercase().starts_with("<!doctype html")
        || text.trim_start().starts_with("<html")
    {
        "html"
    } else {
        "text"
    };
    Ok(RemoteDocument {
        status,
        final_url: final_url.to_string(),
        content_type,
        kind: kind.into(),
        body: text.chars().take(MAX_TEXT_CHARS).collect(),
    })
}

async fn ensure_ocr_models(models_dir: &Path) -> Result<(PathBuf, PathBuf), String> {
    std::fs::create_dir_all(models_dir).map_err(|e| format!("failed to create OCR model cache: {e}"))?;
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;
    let mut paths = Vec::new();
    for (name, url) in [
        ("text-detection.onnx", OCRS_DETECTION_URL),
        ("text-recognition.onnx", OCRS_RECOGNITION_URL),
    ] {
        let path = models_dir.join(name);
        if !path.exists() {
            let response = client.get(url).send().await.map_err(|e| format!("OCR model download failed: {e}"))?;
            if !response.status().is_success() {
                return Err(format!("OCR model download returned HTTP {}", response.status()));
            }
            let bytes = response.bytes().await.map_err(|e| format!("OCR model download failed: {e}"))?;
            std::fs::write(&path, &bytes).map_err(|e| format!("failed to save OCR model: {e}"))?;
        }
        paths.push(path);
    }
    Ok((paths[0].clone(), paths[1].clone()))
}

fn ocr_image_bytes(bytes: &[u8], detection_model: &Path, recognition_model: &Path) -> Result<Vec<String>, String> {
    let img = image::load_from_memory(bytes).map_err(|e| format!("image decode failed: {e}"))?;
    let (width, height) = img.dimensions();
    if width == 0 || height == 0 || width > 12_000 || height > 12_000 {
        return Err("image dimensions are out of range".into());
    }
    let rgb = img.to_rgb8();
    let detection = Model::load_file(detection_model).map_err(|e| format!("OCR detection model failed: {e}"))?;
    let recognition = Model::load_file(recognition_model).map_err(|e| format!("OCR recognition model failed: {e}"))?;
    let engine = OcrEngine::new(OcrEngineParams {
        detection_model: Some(detection),
        recognition_model: Some(recognition),
        ..Default::default()
    }).map_err(|e| format!("OCR engine failed: {e}"))?;
    let source = ImageSource::from_bytes(rgb.as_raw(), rgb.dimensions()).map_err(|e| format!("OCR input failed: {e}"))?;
    let input = engine.prepare_input(source).map_err(|e| format!("OCR prepare failed: {e}"))?;
    let words = engine.detect_words(&input).map_err(|e| format!("OCR detect failed: {e}"))?;
    let lines = engine.find_text_lines(&input, &words);
    let texts = engine.recognize_text(&input, &lines).map_err(|e| format!("OCR recognize failed: {e}"))?;
    let mut out = Vec::new();
    for line in texts.iter().flatten() {
        let text = line.to_string().trim().to_string();
        if text.len() > 1 && !out.contains(&text) {
            out.push(text);
        }
    }
    Ok(out)
}

#[tauri::command]
async fn web_ocr_image(app: tauri::AppHandle, url: String) -> Result<OcrDocument, String> {
    use tauri::Manager;
    let target = validate_remote_url(&url)?;
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::limited(5))
        .user_agent("Mozilla/5.0 (compatible; SpoonsAndForks/2.0 nutrition label lookup)")
        .build()
        .map_err(|e| e.to_string())?;
    let response = client.get(target).send().await.map_err(|e| format!("image request failed: {e}"))?;
    let final_url = validate_remote_url(response.url().as_str())?;
    if !response.status().is_success() {
        return Err(format!("image fetch returned HTTP {}", response.status()));
    }
    if response.content_length().is_some_and(|n| n > MAX_IMAGE_BYTES as u64) {
        return Err("image is too large".into());
    }
    let bytes = response.bytes().await.map_err(|e| format!("failed to read image: {e}"))?;
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err("image is too large".into());
    }
    let cache_dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("ocr-models");
    let (detection, recognition) = ensure_ocr_models(&cache_dir).await?;
    let lines = tauri::async_runtime::spawn_blocking(move || ocr_image_bytes(&bytes, &detection, &recognition))
        .await
        .map_err(|e| format!("OCR task failed: {e}"))??;
    let text = lines.join("\n");
    Ok(OcrDocument { final_url: final_url.to_string(), lines, text })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|_app, _argv, _cwd| {}));
    }

    builder
        .plugin(tauri_plugin_m3::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_google_auth::init())
        .setup(|app| {
            #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                app.deep_link().register_all()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![web_fetch, web_ocr_image])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "live network"]
    fn ocrs_extracts_text_from_product_photo() {
        let manifest = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let cache = manifest.parent().unwrap().join("node_modules/.cache");
        let bytes = std::fs::read(cache.join("malpani-hires.jpg")).expect("image");
        let det = cache.join("ocr-models/text-detection.onnx");
        let rec = cache.join("ocr-models/text-recognition.onnx");
        let lines = super::ocr_image_bytes(&bytes, &det, &rec).expect("ocr");
        println!("LINES:\n{}", lines.join("\n"));
        assert!(!lines.is_empty());
    }

    #[test]
    #[ignore = "live network"]
    fn parses_official_pdf() {
        let doc = tauri::async_runtime::block_on(super::fetch_remote_document(
            "https://www.rollsmania.com/assets/RM%20Nutritional%20Value%20A4.pdf",
        ))
        .expect("fetch failed");
        assert_eq!(doc.kind, "pdf");
        assert!(doc.body.contains("VEG CHEESE ROLL"));
        assert!(doc.body.contains("618.54"));
    }
}
