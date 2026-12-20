use std::collections::{HashMap, HashSet};
use std::env;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use futures_util::StreamExt;
use regex::Regex;
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, USER_AGENT};
use serde_json::Value;
use tauri::{AppHandle, Emitter};
use tokio::fs::File;
use tokio::io::AsyncWriteExt;
use url::Url;

use crate::cache;
use crate::models::{Addon, AppUpdateInfo, CompatibilityInfo, DownloadInfo, DownloadProgressEvent, ReleaseNotes};
use crate::parser::{detect_platform, extract_github_repo};
use crate::translator;

const GITHUB_API_BASE: &str = "https://api.github.com";

/// Returns a clone of the client in `cell`, building it on first use.
/// `reqwest::Client` is an `Arc` handle, so clones share one connection pool.
pub fn cached_client(
    cell: &OnceLock<reqwest::Client>,
    build: impl FnOnce() -> Result<reqwest::Client, String>,
) -> Result<reqwest::Client, String> {
    if let Some(client) = cell.get() {
        return Ok(client.clone());
    }
    let client = build()?;
    Ok(cell.get_or_init(|| client).clone())
}

/// HTTP client that carries the user's GitHub token. Use only for GitHub hosts.
/// Reused across calls and rebuilt only when the saved token changes.
pub fn build_http_client() -> Result<reqwest::Client, String> {
    static CACHE: Mutex<Option<(Option<String>, reqwest::Client)>> = Mutex::new(None);
    let token = current_github_token();
    let mut guard = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((cached_token, client)) = guard.as_ref() {
        if *cached_token == token {
            return Ok(client.clone());
        }
    }
    let client = build_client(token.as_deref(), ClientTimeout::Api)?;
    *guard = Some((token, client.clone()));
    Ok(client)
}

/// HTTP client without the GitHub token, for any non-GitHub host.
pub fn build_public_http_client() -> Result<reqwest::Client, String> {
    static CACHE: OnceLock<reqwest::Client> = OnceLock::new();
    cached_client(&CACHE, || build_client(None, ClientTimeout::Api))
}

/// Download client. Large add-on ZIPs need more than the short API timeout.
pub fn build_download_http_client(github: bool) -> Result<reqwest::Client, String> {
    if github {
        static CACHE: Mutex<Option<(Option<String>, reqwest::Client)>> = Mutex::new(None);
        let token = current_github_token();
        let mut guard = CACHE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((cached_token, client)) = guard.as_ref() {
            if *cached_token == token {
                return Ok(client.clone());
            }
        }
        let client = build_client(token.as_deref(), ClientTimeout::Download)?;
        *guard = Some((token, client.clone()));
        Ok(client)
    } else {
        static CACHE: OnceLock<reqwest::Client> = OnceLock::new();
        cached_client(&CACHE, || build_client(None, ClientTimeout::Download))
    }
}

fn current_github_token() -> Option<String> {
    cache::load_settings()
        .github_token
        .filter(|t| !t.trim().is_empty())
        .or_else(|| env::var("GITHUB_TOKEN").ok().filter(|t| !t.trim().is_empty()))
}

/// True when the URL points at a GitHub-owned host where the token is meant to be sent.
fn is_github_host(raw_url: &str) -> bool {
    Url::parse(raw_url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
        .map(|h| {
            matches!(
                h.as_str(),
                "github.com" | "api.github.com" | "codeload.github.com" | "raw.githubusercontent.com"
            )
        })
        .unwrap_or(false)
}

#[derive(Clone, Copy)]
enum ClientTimeout {
    Api,
    Download,
}

fn build_client(token: Option<&str>, timeout: ClientTimeout) -> Result<reqwest::Client, String> {
    let mut headers = HeaderMap::new();
    headers.insert(
        USER_AGENT,
        HeaderValue::from_static(concat!("ablend-manager/", env!("CARGO_PKG_VERSION"))),
    );
    headers.insert(
        ACCEPT,
        HeaderValue::from_static("application/vnd.github+json"),
    );

    if let Some(token) = token {
        if let Ok(val) = HeaderValue::from_str(&format!("Bearer {}", token.trim())) {
            headers.insert(AUTHORIZATION, val);
        }
    }

    let mut builder = reqwest::Client::builder()
        .default_headers(headers)
        .connect_timeout(Duration::from_secs(20));
    builder = match timeout {
        ClientTimeout::Api => builder.timeout(Duration::from_secs(30)),
        // Official extension archives can exceed 100 MB, so the download client
        // uses a stall timeout instead of the short API request timeout.
        ClientTimeout::Download => builder
            .read_timeout(Duration::from_secs(60))
            .timeout(Duration::from_secs(20 * 60)),
    };
    builder
        .build()
        .map_err(|e| tr!("Failed to create HTTP client: {e}", "HTTP 클라이언트 생성 실패: {e}"))
}

pub async fn fetch_github_stars_batch(repos: &[String]) -> HashMap<String, u64> {
    let mut out = HashMap::new();
    if repos.is_empty() {
        return out;
    }

    let Ok(client) = build_http_client() else {
        return out;
    };

    for chunk in repos.chunks(12) {
        let query = chunk
            .iter()
            .map(|r| format!("repo:{r}"))
            .collect::<Vec<_>>()
            .join(" ");

        let url = format!("{GITHUB_API_BASE}/search/repositories");
        let resp = client
            .get(&url)
            .query(&[("q", query.as_str()), ("per_page", "100")])
            .send()
            .await;

        if let Ok(r) = resp {
            if r.status().is_success() {
                if let Ok(json) = r.json::<Value>().await {
                    if let Some(items) = json.get("items").and_then(|v| v.as_array()) {
                        for item in items {
                            if let (Some(full_name), Some(stars)) = (
                                item.get("full_name").and_then(|v| v.as_str()),
                                item.get("stargazers_count").and_then(|v| v.as_u64()),
                            ) {
                                out.insert(full_name.to_lowercase(), stars);
                            }
                        }
                    }
                }
            } else if r.status().as_u16() == 403 {
                break;
            }
        }

        if repos.len() > 12 {
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    }

    out
}

/// Fetch GitHub latest release notes (changelog) for an add-on.
pub async fn fetch_release_notes(addon: &Addon) -> Result<Option<ReleaseNotes>, String> {
    let Some(repo) = addon
        .github_repo
        .clone()
        .or_else(|| extract_github_repo(&addon.url))
    else {
        return Ok(None);
    };

    let client = build_http_client()?;
    let url = format!("{GITHUB_API_BASE}/repos/{repo}/releases/latest");
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| tr!("Failed to fetch release notes: {e}", "릴리즈 노트 조회 실패: {e}"))?;

    if resp.status().as_u16() == 404 {
        return Ok(None);
    }
    if resp.status().as_u16() == 403 {
        return Err(tr!("GitHub API rate limit reached. Add a GitHub token in Settings.", "GitHub API 요청 한도 초과 — 설정에서 GitHub 토큰을 입력해 주세요."));
    }
    if !resp.status().is_success() {
        return Err(tr!("Release notes error (HTTP {})", "릴리즈 노트 응답 오류 (HTTP {})", resp.status()));
    }

    let data: Value = resp.json().await.map_err(|e| e.to_string())?;
    let tag = data
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("latest")
        .to_string();
    let title = data
        .get("name")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&tag)
        .to_string();
    let published_at = data
        .get("published_at")
        .and_then(|v| v.as_str())
        .map(|s| s.chars().take(10).collect::<String>());
    let raw_body = data
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let body = if raw_body.is_empty() {
        tr!("No release changelog is available.", "등록된 릴리즈 변경 내역이 없습니다.")
    } else if raw_body.chars().count() > 3500 {
        format!("{}...", raw_body.chars().take(3500).collect::<String>())
    } else {
        raw_body.to_string()
    };
    let html_url = data
        .get("html_url")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("https://github.com/{repo}/releases"));

    Ok(Some(ReleaseNotes {
        tag,
        title,
        published_at,
        body,
        html_url,
    }))
}

/// Parse a user-supplied GitHub repository URL (or owner/repo) and build a custom Addon entry.
pub async fn fetch_custom_github_addon(
    raw_input: &str,
    category: Option<String>,
) -> Result<Addon, String> {
    let trimmed = raw_input.trim();
    let repo = extract_github_repo(trimmed).or_else(|| {
        let clean = trimmed.trim_matches('/').trim_end_matches(".git");
        let parts: Vec<&str> = clean.split('/').collect();
        if parts.len() == 2 && !parts[0].is_empty() && !parts[1].is_empty() && !parts[0].contains(':') {
            Some(format!("{}/{}", parts[0], parts[1]))
        } else {
            None
        }
    });

    let Some(repo) = repo else {
        return Err(tr!("Enter a valid GitHub repository URL or owner/repo (e.g. https://github.com/owner/repo).", "올바른 GitHub 저장소 URL 또는 owner/repo 형식을 입력해 주세요. (예: https://github.com/owner/repo)"));
    };

    let client = build_http_client()?;
    let repo_url = format!("{GITHUB_API_BASE}/repos/{repo}");
    let resp = client
        .get(&repo_url)
        .send()
        .await
        .map_err(|e| tr!("Failed to look up the GitHub repository: {e}", "GitHub 저장소 조회 실패: {e}"))?;

    if !resp.status().is_success() {
        return Err(tr!(
            "GitHub repository not found (HTTP {}): {repo}", "GitHub 저장소를 찾을 수 없습니다 (HTTP {}): {repo}",
            resp.status()
        ));
    }

    let data: Value = resp.json().await.map_err(|e| e.to_string())?;
    let name = data
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or_else(|| repo.rsplit('/').next().unwrap_or("Custom Add-on"))
        .to_string();
    let description = data
        .get("description")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let stars = data.get("stargazers_count").and_then(|v| v.as_u64());
    let html_url = data
        .get("html_url")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("https://github.com/{repo}"));

    let description_ko = if !description.is_empty() {
        translator::translate_text_once(&description).await
    } else {
        None
    };

    let mut addon = Addon {
        id: format!("custom-{}", repo.to_lowercase().replace('/', "-")),
        section: "Add-ons".to_string(),
        category: category
            .filter(|c| !c.trim().is_empty())
            .unwrap_or_else(|| "Workflow, UI & Utilities".to_string()),
        subcategory: "Custom GitHub".to_string(),
        name,
        description,
        url: html_url,
        is_paid: false,
        is_github: true,
        github_repo: Some(repo.clone()),
        platform: "Custom GitHub".to_string(),
        extra_links: HashMap::new(),
        description_ko,
        download_info: None,
        github_stars: stars,
        release_downloads: None,
        is_recent: false,
        added_date: Some(chrono::Utc::now().format("%Y-%m-%d").to_string()),
        compatibility: None,
    };

    if let Ok(dl) = resolve_addon_download(&addon).await {
        addon.download_info = Some(dl);
    }

    Ok(addon)
}

/// Inspect a GitHub repository for `blender_manifest.toml` (Blender 4.2+ Extension)
/// or `__init__.py` (`bl_info["blender"]`) to report minimum supported Blender version.
pub async fn check_github_compatibility(repo: &str) -> Result<CompatibilityInfo, String> {
    let client = build_http_client()?;

    let branch = match client.get(format!("{GITHUB_API_BASE}/repos/{repo}")).send().await {
        Ok(r) if r.status().is_success() => r
            .json::<Value>()
            .await
            .ok()
            .and_then(|v| v.get("default_branch")?.as_str().map(|s| s.to_string()))
            .unwrap_or_else(|| "main".to_string()),
        _ => "main".to_string(),
    };

    let manifest_url = format!("https://raw.githubusercontent.com/{repo}/{branch}/blender_manifest.toml");
    if let Ok(resp) = client.get(&manifest_url).send().await {
        if resp.status().is_success() {
            if let Ok(body) = resp.text().await {
                static MANIFEST_RE: OnceLock<Regex> = OnceLock::new();
                let re = MANIFEST_RE.get_or_init(|| {
                    Regex::new(r#"blender_version_min\s*=\s*["']([^"']+)["']"#).expect("valid regex")
                });
                let min_ver = re
                    .captures(&body)
                    .and_then(|c| c.get(1))
                    .map(|m| m.as_str().to_string());
                let summary = match &min_ver {
                    Some(v) => tr!("Supports Blender {v}+ (4.2+ extension format)", "Blender {v}+ 지원 (4.2+ Extension 규격)"),
                    None => tr!("Uses the Blender 4.2+ extension format", "Blender 4.2+ Extension 규격 확인됨"),
                };
                return Ok(CompatibilityInfo {
                    min_blender_version: min_ver.or_else(|| Some("4.2.0".to_string())),
                    is_extension_42: true,
                    source_file: Some("blender_manifest.toml".to_string()),
                    summary,
                });
            }
        }
    }

    let init_url = format!("https://raw.githubusercontent.com/{repo}/{branch}/__init__.py");
    if let Ok(resp) = client.get(&init_url).send().await {
        if resp.status().is_success() {
            if let Ok(body) = resp.text().await {
                static BL_INFO_RE: OnceLock<Regex> = OnceLock::new();
                let re = BL_INFO_RE.get_or_init(|| {
                    Regex::new(
                        r#"["']blender["']\s*:\s*\(\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*(\d+))?\s*\)"#,
                    )
                    .expect("valid regex")
                });
                if let Some(caps) = re.captures(&body) {
                    let major = caps.get(1).map(|m| m.as_str()).unwrap_or("3");
                    let minor = caps.get(2).map(|m| m.as_str()).unwrap_or("0");
                    let patch = caps.get(3).map(|m| m.as_str()).unwrap_or("0");
                    let min_ver = format!("{major}.{minor}.{patch}");
                    return Ok(CompatibilityInfo {
                        min_blender_version: Some(min_ver.clone()),
                        is_extension_42: false,
                        source_file: Some("__init__.py".to_string()),
                        summary: tr!("Supports Blender {min_ver}+ (legacy add-on)", "Blender {min_ver}+ 지원 (Legacy Add-on)"),
                    });
                }
            }
        }
    }

    Ok(CompatibilityInfo {
        min_blender_version: None,
        is_extension_42: false,
        source_file: None,
        summary: tr!("No version manifest at the repository root (check inside the release ZIP)", "루트에서 버전 매니페스트를 찾지 못했습니다 (릴리즈 ZIP 내 확인 필요)"),
    })
}

fn is_badge_or_noise_image(url: &str) -> bool {
    let lower = url.to_lowercase();
    if lower.starts_with("data:") || lower.is_empty() {
        return true;
    }
    let blocked = [
        "shields.io",
        "img.shields.io",
        "badgen.net",
        "badge.fury.io",
        "travis-ci",
        "coveralls.io",
        "codecov.io",
        "github.com/workflows",
        "/actions/workflows/",
        "buymeacoffee.com",
        "ko-fi.com",
        "patreon.com",
        "paypal.com",
        "paypalobjects.com",
        "opencollective.com",
        "gumroad.com/button",
        "discord.com/api/guilds",
        "star-history.com",
        "contrib.rocks",
        "komarev.com",
        "visitor-badge",
        "hitwebcounter",
        "favicon",
        "logo-blender",
    ];
    if blocked.iter().any(|b| lower.contains(b)) {
        return true;
    }
    if lower.ends_with(".svg") || lower.contains(".svg?") {
        return true;
    }
    false
}

fn normalize_github_image_url(raw: &str, repo: &str, branch: &str) -> Option<String> {
    let trimmed = raw.trim().trim_matches(|c| c == '"' || c == '\'' || c == '<' || c == '>');
    if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with("mailto:") {
        return None;
    }
    let resolved = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        if trimmed.contains("github.com/") && trimmed.contains("/blob/") {
            trimmed
                .replace("https://github.com/", "https://raw.githubusercontent.com/")
                .replace("/blob/", "/")
        } else {
            trimmed.to_string()
        }
    } else {
        let rel = trimmed.trim_start_matches("./").trim_start_matches('/');
        format!("https://raw.githubusercontent.com/{repo}/{branch}/{rel}")
    };

    if is_badge_or_noise_image(&resolved) {
        return None;
    }
    Some(resolved)
}

/// Extract up to 4 preview screenshot / GIF URLs from GitHub README or Blender Extensions page.
pub async fn fetch_addon_previews(addon: &Addon) -> Result<Vec<String>, String> {
    let client = build_http_client()?;
    let mut results: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    let repo_opt = addon
        .github_repo
        .clone()
        .or_else(|| extract_github_repo(&addon.url));

    if let Some(repo) = repo_opt {
        static MD_IMG_RE: OnceLock<Regex> = OnceLock::new();
        static HTML_IMG_RE: OnceLock<Regex> = OnceLock::new();
        let md_re = MD_IMG_RE.get_or_init(|| {
            Regex::new(r#"!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)"#).expect("valid regex")
        });
        let html_re = HTML_IMG_RE.get_or_init(|| {
            Regex::new(r#"(?i)<img[^>]+src\s*=\s*["']([^"']+)["']"#).expect("valid regex")
        });

        let mut readme_body: Option<(String, String)> = None;
        for branch in ["HEAD", "main", "master"] {
            let url = format!("https://raw.githubusercontent.com/{repo}/{branch}/README.md");
            if let Ok(resp) = client.get(&url).send().await {
                if resp.status().is_success() {
                    if let Ok(txt) = resp.text().await {
                        if !txt.trim().is_empty() {
                            let resolved_branch = if branch == "HEAD" { "main" } else { branch };
                            readme_body = Some((txt, resolved_branch.to_string()));
                            break;
                        }
                    }
                }
            }
        }

        if let Some((body, branch)) = readme_body {
            for cap in md_re.captures_iter(&body) {
                if let Some(m) = cap.get(1) {
                    if let Some(u) = normalize_github_image_url(m.as_str(), &repo, &branch) {
                        if seen.insert(u.clone()) {
                            results.push(u);
                            if results.len() >= 4 {
                                return Ok(results);
                            }
                        }
                    }
                }
            }
            for cap in html_re.captures_iter(&body) {
                if let Some(m) = cap.get(1) {
                    if let Some(u) = normalize_github_image_url(m.as_str(), &repo, &branch) {
                        if seen.insert(u.clone()) {
                            results.push(u);
                            if results.len() >= 4 {
                                return Ok(results);
                            }
                        }
                    }
                }
            }
        }
        return Ok(results);
    }

    let ext_page_url = if addon.url.contains("extensions.blender.org") {
        Some(addon.url.clone())
    } else if addon.id.starts_with("bext-") {
        Some(format!(
            "https://extensions.blender.org/add-ons/{}/",
            addon.id.trim_start_matches("bext-")
        ))
    } else {
        addon.extra_links.get("Blender Extensions").cloned()
    };

    if let Some(page_url) = ext_page_url {
        let public_client = build_public_http_client()?;
        if let Ok(resp) = public_client
            .get(&page_url)
            .header(ACCEPT, "text/html,application/xhtml+xml")
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(html) = resp.text().await {
                    static OG_RE: OnceLock<Regex> = OnceLock::new();
                    static MEDIA_IMG_RE: OnceLock<Regex> = OnceLock::new();
                    let og_re = OG_RE.get_or_init(|| {
                        Regex::new(
                            r#"(?i)<meta[^>]+property\s*=\s*["']og:image["'][^>]+content\s*=\s*["']([^"']+)["']"#,
                        )
                        .expect("valid regex")
                    });
                    let media_re = MEDIA_IMG_RE.get_or_init(|| {
                        Regex::new(r#"(?i)<img[^>]+src\s*=\s*["']([^"']*(?:/media/|/images/)[^"']+)["']"#)
                            .expect("valid regex")
                    });

                    let base = Url::parse(&page_url).ok();
                    let mut push_url = |raw: &str| -> usize {
                        let resolved = if raw.starts_with("http://") || raw.starts_with("https://") {
                            raw.to_string()
                        } else if let Some(ref b) = base {
                            b.join(raw).map(|u| u.to_string()).unwrap_or_default()
                        } else {
                            String::new()
                        };
                        if !resolved.is_empty()
                            && !is_badge_or_noise_image(&resolved)
                            && !resolved.to_lowercase().contains("avatar")
                            && seen.insert(resolved.clone())
                        {
                            results.push(resolved);
                        }
                        results.len()
                    };

                    for cap in og_re.captures_iter(&html) {
                        if let Some(m) = cap.get(1) {
                            if push_url(m.as_str()) >= 4 {
                                return Ok(results);
                            }
                        }
                    }
                    for cap in media_re.captures_iter(&html) {
                        if let Some(m) = cap.get(1) {
                            if push_url(m.as_str()) >= 4 {
                                return Ok(results);
                            }
                        }
                    }
                }
            }
        }
    }

    Ok(results)
}

fn asset_sha256(asset: &Value) -> Option<String> {
    asset
        .get("digest")
        .and_then(|v| v.as_str())
        .and_then(crate::integrity::normalize_sha256)
}

fn pick_best_zip_asset(assets: &[Value]) -> Option<(String, String, Option<String>)> {
    let mut candidates: Vec<(String, String, Option<String>)> = assets
        .iter()
        .filter_map(|asset| {
            let name = asset.get("name")?.as_str()?;
            let url = asset.get("browser_download_url")?.as_str()?;
            if name.to_lowercase().ends_with(".zip") {
                Some((name.to_string(), url.to_string(), asset_sha256(asset)))
            } else {
                None
            }
        })
        .collect();

    if candidates.is_empty() {
        return None;
    }
    candidates.sort_by_key(|(name, _, _)| {
        let lower = name.to_lowercase();
        let mut penalty: i32 = 0;
        if lower.contains("source") || lower.contains("src") {
            penalty += 2;
        }
        if lower.contains("blender") || lower.contains("addon") || lower.contains("extension") {
            penalty -= 1;
        }
        (penalty, name.len())
    });
    candidates.into_iter().next()
}

async fn lookup_default_branch(client: &reqwest::Client, repo: &str) -> String {
    let repo_url = format!("{GITHUB_API_BASE}/repos/{repo}");
    match client.get(&repo_url).send().await {
        Ok(r) if r.status().is_success() => r
            .json::<Value>()
            .await
            .ok()
            .and_then(|v| v.get("default_branch")?.as_str().map(|s| s.to_string()))
            .unwrap_or_else(|| "main".to_string()),
        _ => "main".to_string(),
    }
}

fn branch_fallback(repo: &str, branch: &str, note: String) -> DownloadInfo {
    let repo_name = repo.rsplit('/').next().unwrap_or("addon");
    DownloadInfo {
        strategy: "github_branch".to_string(),
        download_url: format!("https://github.com/{repo}/archive/refs/heads/{branch}.zip"),
        platform: "GitHub".to_string(),
        release_tag: None,
        asset_name: Some(format!("{repo_name}-{branch}.zip")),
        default_branch: Some(branch.to_string()),
        can_direct_download: true,
        note,
        content_hash: None,
    }
}

pub async fn resolve_addon_download(addon: &Addon) -> Result<DownloadInfo, String> {
    let repo_opt = addon
        .github_repo
        .clone()
        .or_else(|| extract_github_repo(&addon.url));

    let Some(repo) = repo_opt else {
        let platform = if addon.platform.is_empty() {
            detect_platform(&addon.url)
        } else {
            addon.platform.clone()
        };
        return Ok(DownloadInfo {
            strategy: "external".to_string(),
            download_url: addon.url.clone(),
            platform: platform.clone(),
            release_tag: None,
            asset_name: None,
            default_branch: None,
            can_direct_download: false,
            note: tr!("Download it from the official {platform} page.", "{platform} 공식 페이지에서 다운로드하세요."),
            content_hash: None,
        });
    };

    let client = build_http_client()?;
    let latest_url = format!("{GITHUB_API_BASE}/repos/{repo}/releases/latest");

    let resp = match client.get(&latest_url).send().await {
        Ok(r) => r,
        Err(err) => {
            let branch = lookup_default_branch(&client, &repo).await;
            return Ok(branch_fallback(
                &repo,
                &branch,
                tr!("GitHub API unavailable ({err}); using the default-branch ZIP", "GitHub API 연결 실패({err}), 기본 브랜치 ZIP 사용"),
            ));
        }
    };

    if resp.status().is_success() {
        let data: Value = resp.json().await.map_err(|e| e.to_string())?;
        let tag = data
            .get("tag_name")
            .or_else(|| data.get("name"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        if let Some(assets) = data.get("assets").and_then(|v| v.as_array()) {
            if let Some((asset_name, download_url, content_hash)) = pick_best_zip_asset(assets) {
                return Ok(DownloadInfo {
                    strategy: "github_release".to_string(),
                    download_url,
                    platform: "GitHub".to_string(),
                    release_tag: tag.clone(),
                    asset_name: Some(asset_name),
                    default_branch: None,
                    can_direct_download: true,
                    note: tr!(
                        "Direct ZIP link for the latest GitHub release ({})", "GitHub 최신 릴리즈({}) ZIP 직링크",
                        tag.as_deref().unwrap_or("latest")
                    ),
                    content_hash,
                });
            }
        }

        if let Some(zipball) = data.get("zipball_url").and_then(|v| v.as_str()) {
            let repo_name = repo.rsplit('/').next().unwrap_or("addon");
            return Ok(DownloadInfo {
                strategy: "github_release".to_string(),
                download_url: zipball.to_string(),
                platform: "GitHub".to_string(),
                release_tag: tag.clone(),
                asset_name: Some(format!(
                    "{repo_name}-{}.zip",
                    tag.as_deref().unwrap_or("latest")
                )),
                default_branch: None,
                can_direct_download: true,
                note: tr!("No ZIP attached to the release; using the source archive ZIP", "릴리즈 첨부 ZIP이 없어 소스 아카이브 ZIP 사용"),
                content_hash: None,
            });
        }
    } else if resp.status().as_u16() == 403 {
        let branch = lookup_default_branch(&client, &repo).await;
        return Ok(branch_fallback(
            &repo,
            &branch,
            tr!("GitHub API rate limit reached; adding a token in Settings is recommended (using the default-branch ZIP)", "GitHub API 요청 한도 초과 — 설정에서 GitHub 토큰 입력 권장 (기본 브랜치 ZIP 사용)"),
        ));
    }

    let default_branch = lookup_default_branch(&client, &repo).await;

    Ok(branch_fallback(
        &repo,
        &default_branch,
        tr!("No releases; using the default branch ({default_branch}) ZIP", "릴리즈가 없어 기본 브랜치({default_branch}) ZIP 링크 제공"),
    ))
}

fn sanitize_filename(name: &str) -> String {
    let mut cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    cleaned = cleaned.trim_matches(|c| c == '.' || c == '_').to_string();
    if cleaned.is_empty() {
        cleaned = "blender_addon.zip".to_string();
    }
    if !cleaned.to_lowercase().ends_with(".zip") {
        cleaned.push_str(".zip");
    }
    cleaned
}

pub async fn download_zip_file(
    app: &AppHandle,
    addon_id: &str,
    url: &str,
    dest_dir: &Path,
    preferred_name: Option<&str>,
    expected_hash: Option<&str>,
) -> Result<PathBuf, String> {
    if !url.starts_with("https://") {
        return Err(tr!(
            "Unsafe download URL protocol (only https links can be downloaded).",
            "안전하지 않은 다운로드 URL 프로토콜입니다 (https 링크만 받을 수 있습니다)."
        ));
    }
    const MAX_DOWNLOAD_BYTES: u64 = 500 * 1024 * 1024;
    tokio::fs::create_dir_all(dest_dir)
        .await
        .map_err(|e| tr!("Failed to create the download folder: {e}", "다운로드 폴더 생성 실패: {e}"))?;

    // Only GitHub hosts get the GitHub token; other download hosts get a token-free client.
    let client = build_download_http_client(is_github_host(url))?;
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| tr!("Download failed due to a network error: {e}", "네트워크 오류로 다운로드에 실패했습니다: {e}"))?;

    if !resp.status().is_success() {
        return Err(tr!("Download failed (HTTP {}): {url}", "다운로드 실패 (HTTP {}): {url}", resp.status()));
    }

    let total = resp.content_length();
    let filename = preferred_name
        .filter(|s| !s.trim().is_empty())
        .map(sanitize_filename)
        .unwrap_or_else(|| sanitize_filename(&format!("{addon_id}.zip")));

    let target = dest_dir.join(filename);
    let tmp = target.with_extension("zip.part");

    let mut file = File::create(&tmp)
        .await
        .map_err(|e| tr!("Failed to create a temporary file: {e}", "임시 파일 생성 실패: {e}"))?;

    let mut downloaded: u64 = 0;
    let mut stream = resp.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| tr!("Download stream error: {e}", "스트림 수신 오류: {e}"))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| tr!("File write error: {e}", "파일 쓰기 오류: {e}"))?;
        downloaded += chunk.len() as u64;
        if downloaded > MAX_DOWNLOAD_BYTES {
            drop(file);
            let _ = tokio::fs::remove_file(&tmp).await;
            return Err(tr!("Stopped: the download is larger than the 500 MB safety limit.", "다운로드 파일 크기가 안전 상한(500 MB)을 초과하여 중단되었습니다."));
        }
        let _ = app.emit(
            "download-progress",
            DownloadProgressEvent {
                addon_id: addon_id.to_string(),
                downloaded,
                total,
                status: "downloading".to_string(),
            },
        );
    }

    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);

    if downloaded == 0 {
        let _ = tokio::fs::remove_file(&tmp).await;
        return Err(tr!("The downloaded file is empty.", "다운로드된 파일이 비어 있습니다."));
    }

    let _ = tokio::fs::remove_file(&target).await;
    tokio::fs::rename(&tmp, &target)
        .await
        .map_err(|e| tr!("Failed to finalize the downloaded file: {e}", "파일 저장 완료 처리 실패: {e}"))?;

    if let Some(expected) = expected_hash.and_then(crate::integrity::normalize_sha256) {
        if let Err(err) = crate::integrity::verify_file_sha256(&target, &expected) {
            let _ = tokio::fs::remove_file(&target).await;
            return Err(err);
        }
    }

    Ok(target)
}

fn needs_release_lookup(addon: &Addon, force: bool) -> bool {
    if addon.github_repo.is_none() && crate::parser::extract_github_repo(&addon.url).is_none() {
        return false;
    }
    if force {
        return true;
    }
    match addon.download_info.as_ref() {
        Some(info) => {
            info.release_tag
                .as_deref()
                .map(|tag| tag.trim().is_empty())
                .unwrap_or(true)
                || info.strategy == "github_branch"
        }
        None => true,
    }
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseRefreshBatch {
    pub items: Vec<(String, DownloadInfo)>,
    pub rate_limited: bool,
}

/// Look up the latest GitHub release for the given add-ons.
/// `force` rechecks add-ons that already have a cached release tag.
/// A rate limit stops the batch and is reported so callers can retry the rest later.
pub async fn refresh_release_info(addons: &[Addon], force: bool) -> Result<ReleaseRefreshBatch, String> {
    let mut items = Vec::new();
    let mut rate_limited = false;
    for addon in addons {
        if !needs_release_lookup(addon, force) {
            continue;
        }
        match resolve_addon_download(addon).await {
            Ok(info) => {
                if info.note.contains("요청 한도") || info.note.to_lowercase().contains("rate limit") {
                    rate_limited = true;
                }
                items.push((addon.id.clone(), info));
            }
            Err(_) => {}
        }
        if rate_limited {
            break;
        }
        tokio::time::sleep(Duration::from_millis(80)).await;
    }
    if items.is_empty() && rate_limited {
        return Err(tr!(
            "GitHub API rate limit reached. Add a GitHub token in Settings.",
            "GitHub API 요청 한도 초과 — 설정에서 GitHub 토큰을 입력해 주세요."
        ));
    }
    Ok(ReleaseRefreshBatch { items, rate_limited })
}


fn parse_semver_parts(v: &str) -> Vec<u32> {
    v.trim()
        .trim_start_matches(['v', 'V'])
        .split('.')
        .map(|p| {
            p.chars()
                .take_while(|c| c.is_ascii_digit())
                .collect::<String>()
                .parse::<u32>()
                .unwrap_or(0)
        })
        .collect()
}

fn is_newer_version(latest: &str, current: &str) -> bool {
    let a = parse_semver_parts(latest);
    let b = parse_semver_parts(current);
    let len = a.len().max(b.len());
    for i in 0..len {
        let va = *a.get(i).unwrap_or(&0);
        let vb = *b.get(i).unwrap_or(&0);
        if va != vb {
            return va > vb;
        }
    }
    false
}

/// Official ABlend Manager repository, used when no custom release repo is set.
pub const DEFAULT_RELEASE_REPO: &str = "soolimcdev/ABlend_Manager";

/// Check GitHub Releases for a newer version of ABlend Manager.
pub async fn check_app_update(raw_repo: &str) -> Result<AppUpdateInfo, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let trimmed = match raw_repo.trim() {
        "" => DEFAULT_RELEASE_REPO,
        repo => repo,
    };

    let repo = extract_github_repo(trimmed).unwrap_or_else(|| {
        trimmed
            .trim_matches('/')
            .trim_end_matches(".git")
            .to_string()
    });
    let parts: Vec<&str> = repo.split('/').collect();
    if parts.len() != 2 || parts[0].is_empty() || parts[1].is_empty() {
        return Err(tr!("Enter a valid GitHub repository (owner/repo).", "올바른 GitHub 저장소 형식(owner/repo)을 입력해 주세요."));
    }

    let client = build_http_client()?;
    let url = format!("{GITHUB_API_BASE}/repos/{repo}/releases/latest");
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| tr!("Could not reach the update server: {e}", "업데이트 서버 연결 실패: {e}"))?;

    if resp.status().as_u16() == 404 {
        return Ok(AppUpdateInfo {
            current_version: current.clone(),
            latest_version: None,
            has_update: false,
            release_url: Some(format!("https://github.com/{repo}/releases")),
            notes: None,
            message: tr!("Current version v{current}. This repository has no published releases yet.", "현재 v{current} — 해당 저장소에 아직 등록된 공식 릴리즈가 없습니다."),
            download_url: None,
            asset_name: None,
            content_hash: None,
        });
    }
    if !resp.status().is_success() {
        return Err(tr!("GitHub release lookup error (HTTP {})", "GitHub 릴리즈 조회 오류 (HTTP {})", resp.status()));
    }

    let data: Value = resp.json().await.map_err(|e| e.to_string())?;
    let tag = data
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    let html_url = data
        .get("html_url")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("https://github.com/{repo}/releases"));
    let notes = data
        .get("body")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().chars().take(600).collect::<String>())
        .filter(|s| !s.is_empty());

    let installer = data
        .get("assets")
        .and_then(|v| v.as_array())
        .and_then(|assets| {
            let mut setup = None;
            let mut msi = None;
            for asset in assets {
                let Some(name) = asset.get("name").and_then(|v| v.as_str()) else { continue };
                let Some(url) = asset.get("browser_download_url").and_then(|v| v.as_str()) else { continue };
                let lower = name.to_lowercase();
                let digest = asset
                    .get("digest")
                    .and_then(|v| v.as_str())
                    .and_then(crate::integrity::normalize_sha256);
                if lower.ends_with("-setup.exe") {
                    setup = Some((name.to_string(), url.to_string(), digest));
                } else if lower.ends_with(".msi") {
                    msi = Some((name.to_string(), url.to_string(), digest));
                }
            }
            setup.or(msi)
        });
    let has_update = !tag.is_empty() && is_newer_version(&tag, &current);
    let clean_tag = tag.trim_start_matches(['v', 'V']);
    let message = if has_update {
        tr!("Version v{clean_tag} is available! (current v{current})", "새 버전 v{clean_tag}이(가) 출시되었습니다! (현재 v{current})")
    } else {
        tr!("You're on the latest version (v{current}).", "현재 최신 버전(v{current})을 사용 중입니다.")
    };

    Ok(AppUpdateInfo {
        current_version: current,
        latest_version: if tag.is_empty() { None } else { Some(tag) },
        has_update,
        release_url: Some(html_url),
        notes,
        message,
        download_url: installer.as_ref().map(|(_, url, _)| url.clone()),
        asset_name: installer.as_ref().map(|(name, _, _)| name.clone()),
        content_hash: installer.and_then(|(_, _, digest)| digest),
    })
}

pub async fn download_app_update(
    download_url: &str,
    asset_name: &str,
    expected_hash: &str,
) -> Result<String, String> {
    let parsed = Url::parse(download_url).map_err(|_| {
        tr!(
            "The update download URL is not valid.",
            "업데이트 다운로드 주소가 올바르지 않습니다."
        )
    })?;
    let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
    let allowed = matches!(
        host.as_str(),
        "github.com" | "objects.githubusercontent.com" | "release-assets.githubusercontent.com"
    );
    if parsed.scheme() != "https" || !allowed {
        return Err(tr!(
            "The updater only downloads installers from GitHub releases.",
            "업데이터는 GitHub 릴리스의 설치 파일만 받습니다."
        ));
    }
    let lower_name = asset_name.to_lowercase();
    if !lower_name.ends_with("-setup.exe") && !lower_name.ends_with(".msi") {
        return Err(tr!(
            "The update file is not an installer.",
            "업데이트 파일이 설치 프로그램이 아닙니다."
        ));
    }
    let dir = cache::app_data_dir().join("updates");
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| tr!("Failed to create the update folder: {e}", "업데이트 폴더 생성 실패: {e}"))?;
    let safe_name = asset_name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') { c } else { '_' })
        .collect::<String>();
    let target = dir.join(if safe_name.is_empty() { "ABlend-Manager-setup.exe".to_string() } else { safe_name });
    let client = build_download_http_client(is_github_host(download_url))?;
    let bytes = client
        .get(download_url)
        .send()
        .await
        .map_err(|e| tr!("Update download failed: {e}", "업데이트 다운로드 실패: {e}"))?
        .error_for_status()
        .map_err(|e| tr!("Update download failed: {e}", "업데이트 다운로드 실패: {e}"))?
        .bytes()
        .await
        .map_err(|e| tr!("Update download failed: {e}", "업데이트 다운로드 실패: {e}"))?;
    tokio::fs::write(&target, &bytes)
        .await
        .map_err(|e| tr!("Failed to save the update installer: {e}", "업데이트 설치 파일을 저장하지 못했습니다: {e}"))?;
    if let Err(err) = crate::integrity::verify_file_sha256(&target, expected_hash) {
        let _ = tokio::fs::remove_file(&target).await;
        return Err(err);
    }
    if lower_name.ends_with(".msi") {
        std::process::Command::new("msiexec")
            .args(["/i", &target.to_string_lossy()])
            .spawn()
            .map_err(|e| tr!("Failed to start the installer: {e}", "설치 프로그램을 시작하지 못했습니다: {e}"))?;
    } else {
        std::process::Command::new(&target)
            .spawn()
            .map_err(|e| tr!("Failed to start the installer: {e}", "설치 프로그램을 시작하지 못했습니다: {e}"))?;
    }
    Ok(tr!(
        "Downloaded the updater and started the installer.",
        "업데이트 설치 파일을 받고 설치를 시작했습니다."
    ))
}
