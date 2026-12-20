use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;
use sha1::{Digest, Sha1};
use url::Url;

use crate::models::{Addon, DownloadInfo};

pub const DEFAULT_README_URL: &str =
    "https://raw.githubusercontent.com/agmmnn/awesome-blender/master/README.md";
pub const DEFAULT_RECENT_URL: &str =
    "https://raw.githubusercontent.com/agmmnn/awesome-blender/master/RECENT.md";

const DEFAULT_SECTIONS: &[&str] = &["Add-ons", "AI & MCP"];
const IGNORED_SECTIONS: &[&str] = &["Symbols", "Contributing", "Recently Added"];
const GITHUB_RESERVED: &[&str] = &[
    "topics",
    "search",
    "explore",
    "orgs",
    "organizations",
    "settings",
    "marketplace",
    "sponsors",
    "features",
    "about",
    "pricing",
    "login",
    "signup",
];

fn heading_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^(#{2,4})\s+(.+?)\s*$").unwrap())
}

fn list_item_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^(\s*)[-*+]\s+(.+?)\s*$").unwrap())
}

fn subcat_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"^(?:(?:\*\*|__)([^*_`\[\]]+?):\s*(?:\*\*|__)|(?:\*\*|__)?([^*_`\[\]]+?)(?:\*\*|__)?\s*:)$",
        )
        .unwrap()
    })
}

fn md_link_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\[([^\]]+)\]\((https?://[^)\s]+)\)").unwrap())
}

fn double_bracket_link_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\[\[([^\]]+)\]\]\((https?://[^)\s]+)\)").unwrap())
}

fn image_badge_link_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"\[!\[([^\]]*)\](?:\([^)]+\)|\[[^\]]*\])\]\((https?://[^)\s]+)\)").unwrap()
    })
}

fn ref_badge_link_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\[!\[[^\]]*\](?:\[[^\]]*\])?\]\[[^\]]*\]").unwrap())
}

fn image_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"!\[[^\]]*\](?:\([^)]+\)|\[[^\]]*\])?").unwrap())
}

fn html_tag_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"<[^>]+>").unwrap())
}

fn leading_sep_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^\s*💰?\s*[:\-–—]\s*").unwrap())
}

fn slug_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"[^a-z0-9]+").unwrap())
}

fn ws_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\s+").unwrap())
}

fn date_heading_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(\d{4}-\d{2}-\d{2})").unwrap())
}

pub fn strip_leading_emoji(text: &str) -> String {
    let no_html = html_tag_re().replace_all(text, "");
    let trimmed = no_html.trim();
    let cleaned = trimmed.trim_start_matches(|c: char| {
        c.is_whitespace()
            || matches!(
                c as u32,
                0x2600..=0x27BF | 0xFE00..=0xFE0F | 0x200D | 0x1F000..=0x1FFFF
            )
    });
    let out = cleaned.trim();
    if out.is_empty() {
        trimmed.to_string()
    } else {
        out.to_string()
    }
}

pub fn extract_github_repo(raw_url: &str) -> Option<String> {
    let parsed = Url::parse(raw_url).ok()?;
    let host = parsed.host_str()?.to_lowercase();
    if host != "github.com" && host != "www.github.com" {
        return None;
    }
    let parts: Vec<&str> = parsed
        .path()
        .trim_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    if parts.len() < 2 {
        return None;
    }
    let owner = parts[0];
    if GITHUB_RESERVED.contains(&owner.to_lowercase().as_str()) {
        return None;
    }
    let repo = parts[1].strip_suffix(".git").unwrap_or(parts[1]);
    if owner.is_empty() || repo.is_empty() {
        return None;
    }
    Some(format!("{owner}/{repo}"))
}

pub fn detect_platform(raw_url: &str) -> String {
    let host = Url::parse(raw_url)
        .ok()
        .and_then(|u| u.host_str().map(|s| s.to_lowercase()))
        .unwrap_or_default();

    if host == "github.com" || host == "www.github.com" {
        "GitHub".to_string()
    } else if host.contains("extensions.blender.org") {
        "Blender Extensions".to_string()
    } else if host.contains("gumroad.com") {
        "Gumroad".to_string()
    } else if host.contains("superhivemarket.com") || host.contains("blendermarket.com") {
        "Superhive".to_string()
    } else if host.contains("gitlab.com") {
        "GitLab".to_string()
    } else if host.contains("codeberg.org") {
        "Codeberg".to_string()
    } else {
        "External".to_string()
    }
}

fn make_addon_id(category: &str, name: &str, url: &str) -> String {
    let lower = name.to_lowercase();
    let slug_raw = slug_re().replace_all(&lower, "-");
    let slug = slug_raw.trim_matches('-');
    let slug_short = if slug.is_empty() {
        "addon"
    } else if slug.len() > 40 {
        &slug[..40]
    } else {
        slug
    };
    let mut hasher = Sha1::new();
    hasher.update(format!("{category}|{name}|{url}").as_bytes());
    let digest = hasher.finalize();
    let hex: String = digest.iter().take(4).map(|b| format!("{b:02x}")).collect();
    format!("{slug_short}-{hex}")
}

pub fn sanitize_description_text(raw_desc: &str) -> (String, HashMap<String, String>) {
    let mut extra_links = HashMap::new();

    let after_badges = image_badge_link_re().replace_all(raw_desc, |caps: &regex::Captures| {
        let label = caps
            .get(1)
            .map(|m| m.as_str().trim())
            .filter(|s| !s.is_empty())
            .unwrap_or("badge");
        if let Some(href) = caps.get(2) {
            extra_links.insert(label.to_string(), href.as_str().trim().to_string());
        }
        ""
    });

    let after_ref_badges = ref_badge_link_re().replace_all(&after_badges, "");
    let after_imgs = image_re().replace_all(&after_ref_badges, "");

    let after_double = double_bracket_link_re().replace_all(&after_imgs, |caps: &regex::Captures| {
        let label = caps.get(1).map(|m| m.as_str().trim()).unwrap_or("");
        let href = caps.get(2).map(|m| m.as_str().trim()).unwrap_or("");
        if !label.is_empty() && !href.is_empty() {
            extra_links.insert(label.to_string(), href.to_string());
        }
        ""
    });

    let utility_labels = [
        "docs",
        "website",
        "more info",
        "thread",
        "medium",
        "video demo",
        "download",
        "market",
        "repo",
        "blender addon",
        "blender plugin manual",
    ];

    let after_links = md_link_re().replace_all(&after_double, |caps: &regex::Captures| {
        let label = caps.get(1).map(|m| m.as_str().trim()).unwrap_or("");
        let href = caps.get(2).map(|m| m.as_str().trim()).unwrap_or("");
        if utility_labels.contains(&label.to_lowercase().as_str()) {
            extra_links.insert(label.to_string(), href.to_string());
            String::new()
        } else {
            label.to_string()
        }
    });

    let no_html = html_tag_re().replace_all(&after_links, "");
    let no_coin = no_html.replace(['💰', '`'], "");
    let no_empty = no_coin.replace("()", "").replace("[]", "");
    let collapsed = ws_re().replace_all(&no_empty, " ");
    let cleaned = collapsed
        .trim_matches(|c: char| c.is_whitespace() || c == '-' || c == ':')
        .to_string();

    (cleaned, extra_links)
}

/// Parse RECENT.md into a map of lowercase add-on name -> ISO date string (YYYY-MM-DD).
pub fn parse_recent_markdown(recent_md: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut current_date = String::new();

    for line in recent_md.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('#') {
            if let Some(caps) = date_heading_re().captures(trimmed) {
                current_date = caps.get(1).map(|m| m.as_str().to_string()).unwrap_or_default();
            }
            continue;
        }
        if current_date.is_empty() {
            continue;
        }
        if let Some(caps) = md_link_re().captures(trimmed) {
            if let Some(name) = caps.get(1) {
                let key = name.as_str().replace('💰', "").trim().to_lowercase();
                if !key.is_empty() {
                    map.entry(key).or_insert_with(|| current_date.clone());
                }
            }
        }
    }

    map
}

fn parse_item_line(
    content: &str,
    section: &str,
    category: &str,
    subcategory: &str,
) -> Option<Addon> {
    if content.to_lowercase().contains("back to top") || content.starts_with("[↑") {
        return None;
    }

    let without_badges = image_badge_link_re().replace_all(content, "");
    let without_ref = ref_badge_link_re().replace_all(&without_badges, "");
    let without_imgs = image_re().replace_all(&without_ref, "");
    let trimmed = without_imgs.trim();

    let primary = md_link_re().captures(trimmed)?;
    let full_match = primary.get(0)?;
    if full_match.start() > 15 {
        return None;
    }

    let raw_name = primary.get(1)?.as_str().trim();
    let url = primary.get(2)?.as_str().trim().to_string();
    if raw_name.is_empty() || url.is_empty() || url.starts_with('#') {
        return None;
    }

    let is_paid = content.contains('💰');
    let name = raw_name.replace('💰', "").trim().to_string();

    let token = full_match.as_str();
    let remainder = match content.find(token) {
        Some(idx) => &content[idx + token.len()..],
        None => "",
    };
    let remainder = leading_sep_re().replace(remainder, "");
    let (description, extra_links) = sanitize_description_text(&remainder);

    let mut github_repo = extract_github_repo(&url);
    if github_repo.is_none() {
        for (label, extra_url) in &extra_links {
            if matches!(label.to_lowercase().as_str(), "repo" | "github" | "source") {
                if let Some(candidate) = extract_github_repo(extra_url) {
                    github_repo = Some(candidate);
                    break;
                }
            }
        }
    }

    let platform = detect_platform(&url);
    let is_github = github_repo.is_some();

    let download_info = if let Some(ref repo) = github_repo {
        let repo_name = repo.rsplit('/').next().unwrap_or("addon");
        Some(DownloadInfo {
            strategy: "github_branch".to_string(),
            download_url: format!("https://github.com/{repo}/archive/refs/heads/main.zip"),
            platform: "GitHub".to_string(),
            release_tag: None,
            asset_name: Some(format!("{repo_name}-main.zip")),
            default_branch: Some("main".to_string()),
            can_direct_download: true,
            note: tr!("Estimated default-branch ZIP (before the GitHub API lookup)", "GitHub API 조회 전 기본 브랜치 ZIP 추정 경로"),
            content_hash: None,
        })
    } else {
        Some(DownloadInfo {
            strategy: "external".to_string(),
            download_url: url.clone(),
            platform: platform.clone(),
            release_tag: None,
            asset_name: None,
            default_branch: None,
            can_direct_download: false,
            note: tr!("Download it from the official {platform} page.", "{platform} 공식 페이지에서 다운로드하세요."),
            content_hash: None,
        })
    };

    Some(Addon {
        id: make_addon_id(category, &name, &url),
        section: section.to_string(),
        category: category.to_string(),
        subcategory: if subcategory.is_empty() {
            "General".to_string()
        } else {
            subcategory.to_string()
        },
        name,
        description,
        url,
        is_paid,
        is_github,
        github_repo,
        platform,
        extra_links,
        description_ko: None,
        download_info,
        github_stars: None,
        release_downloads: None,
        is_recent: false,
        added_date: None,
        compatibility: None,
    })
}

pub fn parse_awesome_blender_markdown(
    markdown: &str,
    include_all_sections: bool,
) -> Vec<Addon> {
    let mut addons = Vec::new();
    let mut seen_ids = HashSet::new();

    let mut current_section = String::new();
    let mut current_category = String::new();
    let mut current_subcategory = "General".to_string();
    let mut in_details = false;

    for raw_line in markdown.lines() {
        let line = raw_line.trim_end();
        let stripped = line.trim();

        let lower = stripped.to_lowercase();
        if lower.contains("<details") {
            in_details = true;
            continue;
        }
        if lower.contains("</details>") {
            in_details = false;
            continue;
        }
        if in_details || stripped.is_empty() || stripped.starts_with("<!--") {
            continue;
        }

        if let Some(caps) = heading_re().captures(stripped) {
            let level = caps.get(1).map(|m| m.as_str().len()).unwrap_or(0);
            let title = strip_leading_emoji(caps.get(2).map(|m| m.as_str()).unwrap_or(""));
            match level {
                2 => {
                    current_section = title;
                    current_category.clear();
                    current_subcategory = "General".to_string();
                }
                3 => {
                    current_category = title;
                    current_subcategory = "General".to_string();
                }
                4 => {
                    current_subcategory = title;
                }
                _ => {}
            }
            continue;
        }

        if current_section.is_empty()
            || IGNORED_SECTIONS.contains(&current_section.as_str())
            || (!include_all_sections && !DEFAULT_SECTIONS.contains(&current_section.as_str()))
        {
            continue;
        }

        if let Some(caps) = list_item_re().captures(line) {
            let bullet_body = caps.get(2).map(|m| m.as_str().trim()).unwrap_or("");
            if !bullet_body.contains("http://") && !bullet_body.contains("https://") {
                if let Some(sub_caps) = subcat_re().captures(bullet_body) {
                    let sub_raw = sub_caps
                        .get(1)
                        .or_else(|| sub_caps.get(2))
                        .map(|m| m.as_str())
                        .unwrap_or("General");
                    current_subcategory = strip_leading_emoji(sub_raw);
                    continue;
                }
            }

            let effective_category = if current_category.is_empty() {
                current_section.as_str()
            } else {
                current_category.as_str()
            };

            if let Some(addon) = parse_item_line(
                bullet_body,
                &current_section,
                effective_category,
                &current_subcategory,
            ) {
                if seen_ids.insert(addon.id.clone()) {
                    addons.push(addon);
                }
            }
            continue;
        }

        if !stripped.contains("http://") && !stripped.contains("https://") {
            if let Some(sub_caps) = subcat_re().captures(stripped) {
                let sub_raw = sub_caps
                    .get(1)
                    .or_else(|| sub_caps.get(2))
                    .map(|m| m.as_str())
                    .unwrap_or("General");
                current_subcategory = strip_leading_emoji(sub_raw);
            }
        }
    }

    addons
}
