use std::collections::HashMap;
use std::sync::OnceLock;
use std::time::Duration;

use futures_util::stream::{self, StreamExt};
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, USER_AGENT};
use serde_json::Value;
use tauri::{AppHandle, Emitter};

use crate::models::Addon;
use crate::parser::sanitize_description_text;

const TRANSLATE_ENDPOINT: &str = "https://translate.googleapis.com/translate_a/single";
const MYMEMORY_ENDPOINT: &str = "https://api.mymemory.translated.net/get";

fn builtin_ko_map() -> &'static HashMap<String, String> {
    static MAP: OnceLock<HashMap<String, String>> = OnceLock::new();
    MAP.get_or_init(|| {
        let raw = include_str!("builtin_ko.json");
        let parsed: HashMap<String, String> = serde_json::from_str(raw).unwrap_or_default();
        parsed
            .into_iter()
            .map(|(k, v)| (k.to_lowercase(), v))
            .collect()
    })
}

fn build_translate_client() -> Result<reqwest::Client, String> {
    static CACHE: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    crate::resolver::cached_client(&CACHE, new_translate_client)
}

fn new_translate_client() -> Result<reqwest::Client, String> {
    let mut headers = HeaderMap::new();
    headers.insert(
        USER_AGENT,
        HeaderValue::from_static(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
        ),
    );
    headers.insert(
        ACCEPT,
        HeaderValue::from_static("application/json, text/plain, */*"),
    );
    reqwest::Client::builder()
        .default_headers(headers)
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| tr!("Failed to create the translation HTTP client: {e}", "번역 HTTP 클라이언트 생성 실패: {e}"))
}

pub fn polish_korean_translation(text: &str) -> String {
    let replacements = [
        ("절차적으로 ", "자동으로 "),
        ("절차적 ", "자동 생성 "),
        ("절차적인 ", "자동 생성 "),
        ("비파괴적인 ", "원본을 유지하며 수정하는 "),
        ("비파괴적 ", "원본 유지형 "),
        ("비파괴 ", "원본 유지형 "),
        ("파라메트릭 ", "수치 조절형 "),
        ("산포 ", "배치(스캐터링) "),
        ("임포터", "불러오기 도구"),
        ("익스포터", "내보내기 도구"),
        ("스위트", "도구 모음"),
        ("추가 기능", "애드온"),
        ("부가 기능", "애드온"),
        ("메쉬", "메시"),
        ("쉐이더", "셰이더"),
        ("텍스쳐", "텍스처"),
        // No middle dots in UI text: "A·B" lists read as "A, B".
        (" · ", ", "),
        ("·", ", "),
    ];
    let mut out = text.trim().to_string();
    for (src, dst) in replacements {
        out = out.replace(src, dst);
    }
    out
}

pub fn builtin_ko_description(name: &str) -> Option<&'static str> {
    builtin_ko_map()
        .get(&name.trim().to_lowercase())
        .map(|s| s.as_str())
}

async fn translate_via_google(client: &reqwest::Client, text: &str) -> Option<String> {
    let resp = client
        .get(TRANSLATE_ENDPOINT)
        .query(&[
            ("client", "gtx"),
            ("sl", "en"),
            ("tl", "ko"),
            ("dt", "t"),
            ("q", text),
        ])
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let json: Value = resp.json().await.ok()?;
    let sentences = json.get(0)?.as_array()?;
    let mut translated = String::new();
    for seg in sentences {
        if let Some(piece) = seg.get(0).and_then(|v| v.as_str()) {
            translated.push_str(piece);
        }
    }
    let final_text = translated.trim();
    if final_text.is_empty() || final_text.eq_ignore_ascii_case(text) {
        None
    } else {
        Some(final_text.to_string())
    }
}

async fn translate_via_mymemory(client: &reqwest::Client, text: &str) -> Option<String> {
    let resp = client
        .get(MYMEMORY_ENDPOINT)
        .query(&[("q", text), ("langpair", "en|ko")])
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let json: Value = resp.json().await.ok()?;
    let translated = json
        .get("responseData")?
        .get("translatedText")?
        .as_str()?
        .trim();

    if translated.is_empty()
        || translated.eq_ignore_ascii_case(text)
        || translated.contains("MYMEMORY WARNING")
    {
        None
    } else {
        Some(polish_korean_translation(translated))
    }
}

async fn request_translate_single(client: &reqwest::Client, text: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }

    for attempt in 0..2 {
        if let Some(ko) = translate_via_google(client, trimmed).await {
            return Some(polish_korean_translation(&ko));
        }
        tokio::time::sleep(Duration::from_millis(300 * (attempt + 1) as u64)).await;
    }

    translate_via_mymemory(client, trimmed).await
}

/// Fast multi-line batch translator: sends up to 10 single-line descriptions in one request
/// separated by `\n`, falling back to individual translation only if line counts mismatch.
pub async fn translate_chunk_fast(items: &[(usize, String)]) -> Vec<(usize, String)> {
    let Ok(client) = build_translate_client() else {
        return Vec::new();
    };

    let mut out: Vec<(usize, String)> = Vec::new();

    for sub in items.chunks(10) {
        let cleaned: Vec<(usize, String)> = sub
            .iter()
            .map(|(idx, txt)| (*idx, txt.replace(['\r', '\n'], " ").trim().to_string()))
            .filter(|(_, txt)| !txt.is_empty())
            .collect();

        if cleaned.is_empty() {
            continue;
        }

        let joined = cleaned
            .iter()
            .map(|(_, t)| t.as_str())
            .collect::<Vec<_>>()
            .join("\n");

        let mut batch_ok = false;
        if let Some(raw_ko) = translate_via_google(&client, &joined).await {
            let lines: Vec<&str> = raw_ko.lines().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
            if lines.len() == cleaned.len() {
                for ((idx, src), ko_line) in cleaned.iter().zip(lines.iter()) {
                    if !ko_line.is_empty() && !ko_line.eq_ignore_ascii_case(src) {
                        out.push((*idx, polish_korean_translation(ko_line)));
                    }
                }
                batch_ok = true;
            }
        }

        if !batch_ok {
            let mut single_stream = stream::iter(cleaned.into_iter().map(|(idx, text)| {
                let c = client.clone();
                async move {
                    let ko = request_translate_single(&c, &text).await;
                    (idx, ko)
                }
            }))
            .buffer_unordered(2);

            while let Some((idx, ko_opt)) = single_stream.next().await {
                if let Some(ko) = ko_opt {
                    out.push((idx, ko));
                }
            }
        }

        tokio::time::sleep(Duration::from_millis(120)).await;
    }

    out
}

/// Populate natural Korean descriptions for all add-ons.
/// Uses the embedded 196 curated Korean dictionary first (0ms, no rate limits),
/// then uses fast multi-line batching with single-item fallback for any remaining add-ons.
pub async fn populate_korean_descriptions(
    app: Option<&AppHandle>,
    addons: &mut [Addon],
    existing_by_source: &HashMap<String, String>,
) -> usize {
    let mut to_translate: Vec<(usize, String)> = Vec::new();
    let mut newly_filled = 0usize;

    for (idx, addon) in addons.iter_mut().enumerate() {
        let (clean_desc, extra) = sanitize_description_text(&addon.description);
        if clean_desc != addon.description {
            addon.description = clean_desc;
            for (k, v) in extra {
                addon.extra_links.entry(k).or_insert(v);
            }
        }

        if let Some(curated) = builtin_ko_description(&addon.name) {
            addon.description_ko = Some(curated.to_string());
            newly_filled += 1;
            continue;
        }

        if let Some(existing_ko) = addon.description_ko.as_deref() {
            if !existing_ko.trim().is_empty() && !existing_ko.starts_with("[자동 번역") {
                addon.description_ko = Some(polish_korean_translation(existing_ko));
                continue;
            }
        }

        if let Some(prev_ko) = existing_by_source.get(&addon.description) {
            addon.description_ko = Some(polish_korean_translation(prev_ko));
            newly_filled += 1;
            continue;
        }

        if !addon.description.trim().is_empty() {
            to_translate.push((idx, addon.description.clone()));
        }
    }

    if to_translate.is_empty() {
        return newly_filled;
    }

    let total = to_translate.len();
    let mut completed = 0usize;

    for chunk in to_translate.chunks(20) {
        let translated = translate_chunk_fast(chunk).await;
        for (idx, ko) in translated {
            addons[idx].description_ko = Some(ko);
            newly_filled += 1;
        }
        completed += chunk.len();
        if let Some(handle) = app {
            let _ = handle.emit(
                "sync-status",
                tr!("Translating add-ons into Korean... ({completed}/{total})", "애드온 한국어 번역 중... ({completed}/{total})"),
            );
        }
    }

    newly_filled
}

pub async fn translate_text_once(text: &str) -> Option<String> {
    let client = build_translate_client().ok()?;
    request_translate_single(&client, text).await
}


async fn translate_via_google_lang(
    client: &reqwest::Client,
    text: &str,
    target_lang: &str,
) -> Option<String> {
    let resp = client
        .get(TRANSLATE_ENDPOINT)
        .query(&[
            ("client", "gtx"),
            ("sl", "en"),
            ("tl", target_lang),
            ("dt", "t"),
            ("q", text),
        ])
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let json: Value = resp.json().await.ok()?;
    let sentences = json.get(0)?.as_array()?;
    let mut translated = String::new();
    for seg in sentences {
        if let Some(piece) = seg.get(0).and_then(|v| v.as_str()) {
            translated.push_str(piece);
        }
    }
    let final_text = translated.trim();
    if final_text.is_empty() || final_text.eq_ignore_ascii_case(text) {
        None
    } else {
        Some(final_text.to_string())
    }
}

pub async fn translate_chunk_for_lang(
    items: &[(String, String)],
    target_lang: &str,
) -> Vec<(String, String)> {
    let Ok(client) = build_translate_client() else {
        return Vec::new();
    };
    let is_ko = target_lang == "ko";
    let mut out: Vec<(String, String)> = Vec::new();

    for sub in items.chunks(10) {
        let cleaned: Vec<(String, String)> = sub
            .iter()
            .map(|(id, txt)| (id.clone(), txt.replace(['\r', '\n'], " ").trim().to_string()))
            .filter(|(_, txt)| !txt.is_empty())
            .collect();

        if cleaned.is_empty() {
            continue;
        }

        let joined = cleaned
            .iter()
            .map(|(_, t)| t.as_str())
            .collect::<Vec<_>>()
            .join("\n");

        let mut batch_ok = false;
        if let Some(raw_tr) = translate_via_google_lang(&client, &joined, target_lang).await {
            let lines: Vec<&str> = raw_tr
                .lines()
                .map(|l| l.trim())
                .filter(|l| !l.is_empty())
                .collect();
            if lines.len() == cleaned.len() {
                for ((id, src), tr_line) in cleaned.iter().zip(lines.iter()) {
                    if !tr_line.is_empty() && !tr_line.eq_ignore_ascii_case(src) {
                        let polished = if is_ko {
                            polish_korean_translation(tr_line)
                        } else {
                            tr_line.to_string()
                        };
                        out.push((id.clone(), polished));
                    }
                }
                batch_ok = true;
            }
        }

        if !batch_ok {
            for (id, src) in cleaned {
                if let Some(tr) = translate_via_google_lang(&client, &src, target_lang).await {
                    let polished = if is_ko {
                        polish_korean_translation(&tr)
                    } else {
                        tr
                    };
                    out.push((id, polished));
                }
                tokio::time::sleep(Duration::from_millis(80)).await;
            }
        }

        tokio::time::sleep(Duration::from_millis(120)).await;
    }

    out
}
