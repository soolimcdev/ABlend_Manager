use std::collections::HashMap;
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, USER_AGENT};
use serde_json::Value;
use url::Url;

use crate::models::{Addon, CompatibilityInfo, DownloadInfo};

pub const BLENDER_EXTENSIONS_API_URL: &str = "https://extensions.blender.org/api/v1/extensions/";
const BLENDER_EXTENSIONS_SITE_BASE: &str = "https://extensions.blender.org/add-ons/";

fn build_extensions_client() -> Result<reqwest::Client, String> {
    static CACHE: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    crate::resolver::cached_client(&CACHE, new_extensions_client)
}

fn new_extensions_client() -> Result<reqwest::Client, String> {
    let mut headers = HeaderMap::new();
    headers.insert(
        USER_AGENT,
        HeaderValue::from_static(concat!("Blender/4.3.0 (ablend-manager/", env!("CARGO_PKG_VERSION"), ")")),
    );
    headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
    reqwest::Client::builder()
        .default_headers(headers)
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|e| tr!("Failed to create Extensions HTTP client: {e}", "Extensions HTTP 클라이언트 생성 실패: {e}"))
}

fn map_tags_to_category(tags: &[String]) -> (&'static str, String) {
    let first_tag = tags.first().cloned().unwrap_or_else(|| "Extensions".to_string());
    for tag in tags {
        let lower = tag.to_lowercase();
        if lower.contains("model") || lower.contains("mesh") || lower.contains("sculpt") || lower.contains("curve") || lower.contains("add mesh") || lower.contains("cad") {
            return ("Modeling", tag.clone());
        }
        if lower.contains("uv") || lower.contains("texture") || lower.contains("paint") || lower.contains("material") || lower.contains("shading") || lower.contains("bake") {
            return ("Texture/UV", tag.clone());
        }
        if lower.contains("anim") || lower.contains("rig") || lower.contains("grease pencil") {
            return ("Animation", tag.clone());
        }
        if lower.contains("light") || lower.contains("camera") || lower.contains("sequencer") || lower.contains("video") || lower.contains("compositing") {
            return ("Lighting, Camera & Video", tag.clone());
        }
        if lower.contains("render") {
            return ("Render Engine", tag.clone());
        }
        if lower.contains("physics") || lower.contains("simulat") {
            return ("Simulation/Physics", tag.clone());
        }
        if lower.contains("game") {
            return ("GameDev", tag.clone());
        }
        if lower.contains("import") || lower.contains("export") || lower.contains("pipeline") || lower.contains("io") || lower.contains("scan") {
            return ("Pipeline, I/O & 3D Scanning", tag.clone());
        }
        if lower.contains("node") || lower.contains("object") || lower.contains("add curve") {
            return ("Generator/Builder", tag.clone());
        }
    }
    ("Workflow, UI & Utilities", first_tag)
}

fn resolve_archive_url(raw: &str) -> String {
    if raw.starts_with("http://") || raw.starts_with("https://") {
        return raw.to_string();
    }
    if let Ok(base) = Url::parse(BLENDER_EXTENSIONS_API_URL) {
        if let Ok(joined) = base.join(raw) {
            return joined.to_string();
        }
    }
    raw.to_string()
}

/// Fetch official free add-ons from `https://extensions.blender.org/api/v1/extensions/`.
pub async fn fetch_official_extensions() -> Result<Vec<Addon>, String> {
    let client = build_extensions_client()?;
    let resp = client
        .get(BLENDER_EXTENSIONS_API_URL)
        .send()
        .await
        .map_err(|e| tr!("Blender Extensions API request failed: {e}", "Blender Extensions API 요청 실패: {e}"))?;

    if !resp.status().is_success() {
        return Err(tr!(
            "Blender Extensions API error (HTTP {})", "Blender Extensions API 응답 오류 (HTTP {})",
            resp.status()
        ));
    }

    let root: Value = resp
        .json()
        .await
        .map_err(|e| tr!("Failed to parse Blender Extensions JSON: {e}", "Blender Extensions JSON 파싱 실패: {e}"))?;

    let items = root
        .get("data")
        .and_then(|v| v.as_array())
        .or_else(|| root.as_array())
        .ok_or_else(|| tr!("No data array in the Blender Extensions response.", "Blender Extensions 응답에서 data 배열을 찾지 못했습니다."))?;

    let mut addons = Vec::new();
    for item in items {
        let ext_type = item.get("type").and_then(|v| v.as_str()).unwrap_or("add-on");
        if ext_type != "add-on" {
            continue;
        }

        let ext_id = match item.get("id").and_then(|v| v.as_str()) {
            Some(s) if !s.trim().is_empty() => s.trim(),
            _ => continue,
        };
        let name = item
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(ext_id)
            .trim()
            .to_string();
        let tagline = item
            .get("tagline")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let version = item
            .get("version")
            .and_then(|v| v.as_str())
            .unwrap_or("latest")
            .trim()
            .to_string();
        let archive_url_raw = match item.get("archive_url").and_then(|v| v.as_str()) {
            Some(u) if !u.trim().is_empty() => u.trim(),
            _ => continue,
        };
        let archive_url = resolve_archive_url(archive_url_raw);
        let content_hash = item
            .get("archive_hash")
            .and_then(|v| v.as_str())
            .and_then(crate::integrity::normalize_sha256)
            .or_else(|| crate::integrity::sha256_from_download_url(&archive_url));

        let website = item
            .get("website")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
            .unwrap_or_else(|| format!("{BLENDER_EXTENSIONS_SITE_BASE}{ext_id}/"));

        let min_ver = item
            .get("blender_version_min")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let tags: Vec<String> = item
            .get("tags")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|t| t.as_str().map(|s| s.trim().to_string()))
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default();

        let (category, subcategory) = map_tags_to_category(&tags);

        let mut extra_links = HashMap::new();
        let ext_page = format!("{BLENDER_EXTENSIONS_SITE_BASE}{ext_id}/");
        if website != ext_page {
            extra_links.insert("Blender Extensions".to_string(), ext_page);
        }

        let compat_summary = match &min_ver {
            Some(v) => tr!("Supports Blender {v}+ (official Blender Extensions)", "Blender {v}+ 지원 (공식 Blender Extensions)"),
            None => tr!("Supports Blender 4.2+ (official Blender Extensions)", "Blender 4.2+ 지원 (공식 Blender Extensions)"),
        };

        addons.push(Addon {
            id: format!("bext-{ext_id}"),
            section: "Add-ons".to_string(),
            category: category.to_string(),
            subcategory,
            name,
            description: tagline,
            url: website,
            is_paid: false,
            is_github: false,
            github_repo: None,
            platform: "Blender Extensions".to_string(),
            extra_links,
            description_ko: None,
            download_info: Some(DownloadInfo {
                strategy: "blender_extension".to_string(),
                download_url: archive_url,
                platform: "Blender Extensions".to_string(),
                release_tag: Some(format!("v{version}")),
                asset_name: Some(format!("{ext_id}-{version}.zip")),
                default_branch: None,
                can_direct_download: true,
                note: tr!("Direct ZIP install from official Blender Extensions (v{version})", "공식 Blender Extensions (v{version}) 직접 ZIP 설치"),
                content_hash,
            }),
            github_stars: None,
            release_downloads: None,
            is_recent: false,
            added_date: None,
            compatibility: Some(CompatibilityInfo {
                min_blender_version: min_ver.or_else(|| Some("4.2.0".to_string())),
                is_extension_42: true,
                source_file: Some("extensions.blender.org API".to_string()),
                summary: compat_summary,
            }),
        });
    }

    Ok(addons)
}
