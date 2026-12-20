use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};

use chrono::Utc;

use std::collections::HashMap;
use crate::models::{Addon, AppSettings, CatalogPayload, DownloadCacheStats, LanguagePackStatus};

pub fn app_data_dir() -> PathBuf {
    let base = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("AwesomeBlenderManager");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn default_download_dir() -> PathBuf {
    let dir = app_data_dir().join("downloads");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn active_download_dir() -> PathBuf {
    let settings = load_settings();
    let dir = settings
        .download_dir
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_download_dir);
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn default_backup_dir() -> PathBuf {
    let dir = app_data_dir().join("backups");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn get_download_cache_stats() -> Result<DownloadCacheStats, String> {
    let dir = active_download_dir();
    let mut file_count: usize = 0;
    let mut total_bytes: u64 = 0;
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                let name = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                if name.ends_with(".zip") || name.ends_with(".zip.part") {
                    file_count += 1;
                    total_bytes += entry.metadata().map(|m| m.len()).unwrap_or(0);
                }
            }
        }
    }
    Ok(DownloadCacheStats {
        dir_path: dir.to_string_lossy().to_string(),
        file_count,
        total_bytes,
    })
}

pub fn clear_download_cache() -> Result<String, String> {
    let dir = active_download_dir();
    let mut removed: usize = 0;
    let mut freed: u64 = 0;
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                let name = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                if name.ends_with(".zip") || name.ends_with(".zip.part") {
                    let sz = entry.metadata().map(|m| m.len()).unwrap_or(0);
                    if fs::remove_file(&p).is_ok() {
                        removed += 1;
                        freed += sz;
                    }
                }
            }
        }
    }
    let mb = (freed as f64) / (1024.0 * 1024.0);
    Ok(tr!(
        "Cleared download cache: removed {removed} files ({mb:.1} MB freed)", "다운로드 캐시 정리 완료: {removed}개 파일 삭제 ({mb:.1} MB 확보)"
    ))
}

fn catalog_path() -> PathBuf {
    app_data_dir().join("addons.json")
}

static CATALOG_LOCK: Mutex<()> = Mutex::new(());

fn catalog_guard() -> MutexGuard<'static, ()> {
    CATALOG_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Load, change, and save the catalog while no other catalog write can land in between.
pub fn mutate_catalog(
    mutate: impl FnOnce(&mut CatalogPayload),
) -> Result<Option<CatalogPayload>, String> {
    let _guard = catalog_guard();
    let Some(mut payload) = load_catalog_unlocked()? else {
        return Ok(None);
    };
    let before_addons = payload.addons.clone();
    let before_warnings = payload.warnings.clone();
    let before_source = payload.source_url.clone();
    mutate(&mut payload);
    if payload.addons == before_addons
        && payload.warnings == before_warnings
        && payload.source_url == before_source
    {
        return Ok(Some(payload));
    }
    save_catalog_unlocked(&payload.addons, &payload.source_url, payload.warnings.clone()).map(Some)
}

pub fn replace_catalog(
    addons: &[Addon],
    source_url: &str,
    warnings: Vec<String>,
) -> Result<CatalogPayload, String> {
    let _guard = catalog_guard();
    save_catalog_unlocked(addons, source_url, warnings)
}

pub fn replace_catalog_if_missing(
    addons: &[Addon],
    source_url: &str,
    warnings: Vec<String>,
) -> Result<CatalogPayload, String> {
    let _guard = catalog_guard();
    if let Some(existing) = load_catalog_unlocked()? {
        return Ok(existing);
    }
    save_catalog_unlocked(addons, source_url, warnings)
}

fn settings_path() -> PathBuf {
    app_data_dir().join("settings.json")
}

pub fn save_catalog(addons: &[Addon], source_url: &str) -> Result<CatalogPayload, String> {
    save_catalog_with_warnings(addons, source_url, Vec::new())
}

pub fn save_catalog_with_warnings(
    addons: &[Addon],
    source_url: &str,
    warnings: Vec<String>,
) -> Result<CatalogPayload, String> {
    let _guard = catalog_guard();
    save_catalog_unlocked(addons, source_url, warnings)
}

fn save_catalog_unlocked(
    addons: &[Addon],
    source_url: &str,
    warnings: Vec<String>,
) -> Result<CatalogPayload, String> {
    let payload = CatalogPayload {
        schema_version: 1,
        updated_at: Utc::now().to_rfc3339(),
        source_url: source_url.to_string(),
        count: addons.len(),
        addons: addons.to_vec(),
        warnings,
    };
    let json = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    let path = catalog_path();
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, &json).map_err(|e| tr!("Failed to write cache file: {e}", "캐시 파일 쓰기 실패: {e}"))?;
    if fs::rename(&tmp, &path).is_err() {
        let _ = fs::remove_file(&tmp);
        fs::write(&path, &json).map_err(|e| tr!("Failed to save cache file: {e}", "캐시 파일 저장 실패: {e}"))?;
    }
    Ok(payload)
}

pub fn load_catalog() -> Result<Option<CatalogPayload>, String> {
    let _guard = catalog_guard();
    load_catalog_unlocked()
}

fn load_catalog_unlocked() -> Result<Option<CatalogPayload>, String> {
    let path = catalog_path();
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path).map_err(|e| tr!("Failed to read cache: {e}", "캐시 읽기 실패: {e}"))?;
    let payload: CatalogPayload =
        serde_json::from_str(&raw).map_err(|e| tr!("Failed to parse cache: {e}", "캐시 파싱 실패: {e}"))?;
    Ok(Some(payload))
}

fn settings_from_disk() -> AppSettings {
    let path = settings_path();
    if !path.exists() {
        return AppSettings::default();
    }
    fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn disk_language() -> String {
    settings_from_disk().language
}

pub fn load_settings() -> AppSettings {
    let mut settings = settings_from_disk();
    settings.github_token_unreadable = false;
    if let Some(legacy) = settings
        .github_token
        .as_deref()
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .map(str::to_string)
    {
        if crate::secrets::write_github_token(Some(&legacy)).is_ok() {
            settings.github_token = None;
            let _ = save_settings_file(&settings);
        }
    }
    match crate::secrets::read_github_token() {
        crate::secrets::TokenState::Present(token) => {
            settings.github_token = Some(token);
            settings.has_github_token = true;
        }
        crate::secrets::TokenState::Missing => {
            if settings.github_token.as_deref().unwrap_or("").trim().is_empty() {
                settings.github_token = None;
                settings.has_github_token = false;
            } else {
                settings.has_github_token = true;
            }
        }
        crate::secrets::TokenState::Unreadable => {
            if settings
                .github_token
                .as_deref()
                .unwrap_or("")
                .trim()
                .is_empty()
            {
                settings.github_token = None;
                settings.has_github_token = false;
                settings.github_token_unreadable = true;
            } else {
                settings.has_github_token = true;
            }
        }
    }
    settings
}

pub fn settings_for_frontend() -> AppSettings {
    let mut settings = load_settings();
    settings.github_token = None;
    settings
}

fn save_settings_file(settings: &AppSettings) -> Result<(), String> {
    let mut stored = settings.clone();
    stored.github_token = None;
    stored.has_github_token = false;
    stored.github_token_unreadable = false;
    let path = settings_path();
    let json = serde_json::to_string_pretty(&stored).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, &json).map_err(|e| tr!("Failed to write temporary settings file: {e}", "설정 임시 파일 쓰기 실패: {e}"))?;
    if fs::rename(&tmp, &path).is_err() {
        let _ = fs::remove_file(&tmp);
        fs::write(&path, &json).map_err(|e| tr!("Failed to save settings: {e}", "설정 저장 실패: {e}"))?;
    }
    Ok(())
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    crate::i18n::set_language(&settings.language);
    match settings.github_token.as_deref().map(str::trim) {
        Some("") => crate::secrets::write_github_token(None)?,
        Some(token) => crate::secrets::write_github_token(Some(token))?,
        None => {}
    }
    save_settings_file(settings)
}


pub const SUPPORTED_LANGUAGES: &[(&str, &str, &str)] = &[
    ("en", "English", "English (Default)"),
    ("ko", "Korean", "한국어"),
    ("ja", "Japanese", "日本語"),
    ("zh-CN", "Chinese (Simplified)", "简体中文"),
    ("es", "Spanish", "Español"),
    ("de", "German", "Deutsch"),
    ("fr", "French", "Français"),
];

pub fn lang_packs_dir() -> PathBuf {
    let dir = app_data_dir().join("lang_packs");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn sanitize_lang_code(lang: &str) -> Result<String, String> {
    let clean = lang.trim();
    if SUPPORTED_LANGUAGES.iter().any(|(c, _, _)| *c == clean) {
        Ok(clean.to_string())
    } else {
        Err(tr!("Unsupported language code: {clean}", "지원하지 않는 언어 코드입니다: {clean}"))
    }
}

pub fn load_lang_pack(lang: &str) -> Result<HashMap<String, String>, String> {
    let code = sanitize_lang_code(lang)?;
    if code == "en" {
        return Ok(HashMap::new());
    }
    let path = lang_packs_dir().join(format!("{code}.json"));
    if !path.exists() {
        return Ok(HashMap::new());
    }
    let raw = fs::read_to_string(&path).map_err(|e| tr!("Failed to read language pack: {e}", "언어팩 읽기 실패: {e}"))?;
    let map: HashMap<String, String> =
        serde_json::from_str(&raw).map_err(|e| tr!("Failed to parse language pack: {e}", "언어팩 파싱 실패: {e}"))?;
    Ok(map)
}

pub fn save_lang_pack(lang: &str, map: &HashMap<String, String>) -> Result<(), String> {
    let code = sanitize_lang_code(lang)?;
    if code == "en" {
        return Ok(());
    }
    let path = lang_packs_dir().join(format!("{code}.json"));
    let json = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, &json).map_err(|e| tr!("Failed to save temporary language pack: {e}", "언어팩 임시 저장 실패: {e}"))?;
    if fs::rename(&tmp, &path).is_err() {
        let _ = fs::remove_file(&tmp);
        fs::write(&path, &json).map_err(|e| tr!("Failed to save language pack: {e}", "언어팩 저장 실패: {e}"))?;
    }
    Ok(())
}

pub fn delete_lang_pack(lang: &str) -> Result<(), String> {
    let code = sanitize_lang_code(lang)?;
    if code == "en" {
        return Ok(());
    }
    let path = lang_packs_dir().join(format!("{code}.json"));
    if path.exists() {
        fs::remove_file(&path).map_err(|e| tr!("Failed to delete language pack: {e}", "언어팩 삭제 실패: {e}"))?;
    }
    Ok(())
}

pub fn list_lang_pack_statuses() -> Vec<LanguagePackStatus> {
    SUPPORTED_LANGUAGES
        .iter()
        .map(|(code, label, native_label)| {
            if *code == "en" {
                return LanguagePackStatus {
                    code: code.to_string(),
                    label: label.to_string(),
                    native_label: native_label.to_string(),
                    installed: true,
                    entry_count: 0,
                };
            }
            let path = lang_packs_dir().join(format!("{code}.json"));
            let count = fs::read_to_string(&path)
                .ok()
                .and_then(|s| serde_json::from_str::<HashMap<String, String>>(&s).ok())
                .map(|m| m.len())
                .unwrap_or(0);
            LanguagePackStatus {
                code: code.to_string(),
                label: label.to_string(),
                native_label: native_label.to_string(),
                installed: count > 0,
                entry_count: count,
            }
        })
        .collect()
}
