// Declared first so the `tr!` macro is in scope for every module below.
#[macro_use]
pub mod i18n;
pub mod blender;
pub mod cache;
pub mod extensions;
pub mod integrity;
pub mod models;
pub mod parser;
pub mod resolver;
pub mod secrets;
pub mod translator;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};

static TRANSLATING_ACTIVE: AtomicBool = AtomicBool::new(false);

use tauri::{AppHandle, Emitter};
use tauri_plugin_opener::OpenerExt;

use crate::models::{LangPackProgressEvent, LanguagePackStatus};
use crate::models::{
    Addon, AppSettings, AppUpdateInfo, BackupResult, BlenderInstallation, CatalogPayload, CompatibilityInfo,
    DownloadCacheStats, DownloadInfo, DownloadProgressEvent, InstallResult, InstalledAddon,
    MigrationResult, ReleaseNotes,
};

fn norm_name(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect()
}

#[tauri::command]
async fn load_cached_catalog() -> Result<Option<CatalogPayload>, String> {
    let mut payload = match cache::load_catalog()? {
        Some(p) => p,
        None => return Ok(None),
    };
    for addon in &mut payload.addons {
        let (clean_desc, extra) = parser::sanitize_description_text(&addon.description);
        addon.description = clean_desc;
        for (k, v) in extra {
            addon.extra_links.entry(k).or_insert(v);
        }
        if let Some(info) = addon.download_info.as_mut() {
            if info.content_hash.is_none() {
                info.content_hash = integrity::expected_sha256(None, &info.download_url);
            }
        }
        if let Some(ko) = translator::builtin_ko_description(&addon.name) {
            addon.description_ko = Some(ko.to_string());
        } else if let Some(ref existing_ko) = addon.description_ko {
            addon.description_ko = Some(translator::polish_korean_translation(existing_ko));
        }
    }
    Ok(Some(payload))
}

struct TranslatingGuard;
impl Drop for TranslatingGuard {
    fn drop(&mut self) {
        TRANSLATING_ACTIVE.store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
async fn translate_missing_addons(app: AppHandle) -> Result<Option<CatalogPayload>, String> {
    if TRANSLATING_ACTIVE
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return cache::load_catalog();
    }
    let _guard = TranslatingGuard;

    let mut payload = match cache::load_catalog()? {
        Some(p) => p,
        None => return Ok(None),
    };

    let missing_items: Vec<(String, String)> = payload
        .addons
        .iter()
        .filter(|a| {
            !a.description.trim().is_empty()
                && a.description_ko
                    .as_deref()
                    .map(|s| s.trim().is_empty() || s.starts_with("[자동 번역"))
                    .unwrap_or(true)
        })
        .map(|a| (a.id.clone(), a.description.clone()))
        .collect();
    let source_by_id: std::collections::HashMap<String, String> = missing_items
        .iter()
        .map(|(id, description)| (id.clone(), description.clone()))
        .collect();
    let mut translated_pairs: Vec<(String, String, String)> = Vec::new();

    if missing_items.is_empty() {
        return Ok(Some(payload));
    }

    let total = missing_items.len();
    let mut processed = 0usize;
    let _ = app.emit(
        "sync-status",
        tr!("Translating {total} add-ons (including official extensions) into Korean...", "공식 확장 포함 미번역 애드온 {total}개 한국어 번역 시작..."),
    );

    for chunk in missing_items.chunks(30) {
        let keyed: Vec<(usize, String)> = chunk
            .iter()
            .enumerate()
            .map(|(idx, (_, description))| (idx, description.clone()))
            .collect();
        let translated = translator::translate_chunk_fast(&keyed).await;
        let mut live_pairs: Vec<(String, String)> = Vec::new();
        for (idx, ko) in translated {
            let Some((id, _)) = chunk.get(idx) else {
                continue;
            };
            if let Some(addon) = payload.addons.iter_mut().find(|addon| addon.id == *id) {
                addon.description_ko = Some(ko.clone());
            }
            if let Some(source) = source_by_id.get(id) {
                translated_pairs.push((id.clone(), source.clone(), ko.clone()));
            }
            live_pairs.push((id.clone(), ko));
        }
        processed += chunk.len();
        if !live_pairs.is_empty() {
            let _ = app.emit("addons-translated", &live_pairs);
            if let Ok(Some(saved)) = merge_korean_translations(&translated_pairs) {
                payload = saved;
            }
        }
        let _ = app.emit(
            "sync-status",
            tr!("Translating into Korean, including official extensions... ({processed}/{total})", "공식 확장 포함 한국어 번역 중... ({processed}/{total})"),
        );
    }

    if translated_pairs.is_empty() {
        return Ok(cache::load_catalog()?.or(Some(payload)));
    }
    match merge_korean_translations(&translated_pairs) {
        Ok(Some(saved)) => Ok(Some(saved)),
        Ok(None) => {
            cache::replace_catalog_if_missing(
                &payload.addons,
                &payload.source_url,
                payload.warnings.clone(),
            )?;
            Ok(Some(payload))
        }
        Err(err) => Err(err),
    }
}

fn descriptions_match(left: &str, right: &str) -> bool {
    if left == right {
        return true;
    }
    let left_clean = parser::sanitize_description_text(left).0;
    let right_clean = parser::sanitize_description_text(right).0;
    left_clean == right_clean || left_clean == right || right_clean == left
}

fn merge_korean_translations(
    pairs: &[(String, String, String)],
) -> Result<Option<CatalogPayload>, String> {
    cache::mutate_catalog(|latest| {
        let by_id: std::collections::HashMap<&str, (&str, &str)> = pairs
            .iter()
            .map(|(id, source, ko)| (id.as_str(), (source.as_str(), ko.as_str())))
            .collect();
        for addon in &mut latest.addons {
            let Some((source, ko)) = by_id.get(addon.id.as_str()) else {
                continue;
            };
            if !descriptions_match(&addon.description, source) {
                continue;
            }
            let current = addon.description_ko.as_deref().unwrap_or("").trim();
            if current.is_empty() || current.starts_with("[자동 번역") {
                addon.description_ko = Some((*ko).to_string());
            }
        }
    })
}

#[tauri::command]
async fn translate_single_addon(addon_id: String, source_text: String) -> Result<Option<String>, String> {
    let Some(ko) = translator::translate_text_once(&source_text).await else {
        return Ok(None);
    };

    let _ = cache::mutate_catalog(|payload| {
        if let Some(item) = payload.addons.iter_mut().find(|item| item.id == addon_id) {
            if descriptions_match(&item.description, &source_text) {
                item.description_ko = Some(ko.clone());
            }
        }
    });

    Ok(Some(ko))
}

#[tauri::command]
async fn fetch_category_popularity(category: Option<String>) -> Result<Option<CatalogPayload>, String> {
    let payload = match cache::load_catalog()? {
        Some(p) => p,
        None => return Ok(None),
    };

    let target_cat = category.filter(|c| !c.is_empty() && c != "__ALL__");
    let missing_repos: Vec<String> = payload
        .addons
        .iter()
        .filter(|a| {
            let cat_match = match &target_cat {
                Some(cat) => &a.category == cat,
                None => true,
            };
            cat_match && a.is_github && a.github_stars.is_none() && a.github_repo.is_some()
        })
        .filter_map(|a| a.github_repo.clone())
        .take(120)
        .collect();

    if missing_repos.is_empty() {
        return Ok(Some(payload));
    }

    let stars_map = resolver::fetch_github_stars_batch(&missing_repos).await;
    if stars_map.is_empty() {
        return Ok(cache::load_catalog()?.or(Some(payload)));
    }

    let saved = cache::mutate_catalog(|latest| {
        for addon in &mut latest.addons {
            if let Some(ref repo) = addon.github_repo {
                if let Some(&stars) = stars_map.get(&repo.to_lowercase()) {
                    addon.github_stars = Some(stars);
                }
            }
        }
    })?;
    Ok(saved.or(Some(payload)))
}

#[tauri::command]
async fn refresh_catalog(
    app: AppHandle,
    include_all_sections: Option<bool>,
) -> Result<CatalogPayload, String> {
    let _ = app.emit(
        "sync-status",
        tr!("Fetching the awesome-blender list from GitHub and official Blender Extensions...", "GitHub awesome-blender 및 공식 Blender Extensions 목록을 가져오는 중..."),
    );

    let client = resolver::build_http_client()?;
    let resp = client
        .get(parser::DEFAULT_README_URL)
        .send()
        .await
        .map_err(|e| tr!("Failed to download README.md: {e}", "README.md 다운로드 실패: {e}"))?;

    if !resp.status().is_success() {
        return Err(tr!("GitHub error (HTTP {})", "GitHub 응답 오류 (HTTP {})", resp.status()));
    }

    let markdown = resp
        .text()
        .await
        .map_err(|e| tr!("Failed to read the response body: {e}", "응답 본문 읽기 실패: {e}"))?;

    let (recent_map, official_result) = tokio::join!(
        async {
            match client.get(parser::DEFAULT_RECENT_URL).send().await {
                Ok(r) if r.status().is_success() => r
                    .text()
                    .await
                    .map(|txt| parser::parse_recent_markdown(&txt))
                    .unwrap_or_default(),
                _ => HashMap::new(),
            }
        },
        extensions::fetch_official_extensions()
    );
    let mut warnings = Vec::new();
    let official_exts = match official_result {
        Ok(items) => items,
        Err(err) => {
            warnings.push(tr!(
                "Official Blender Extensions could not be loaded: {err}",
                "공식 Blender Extensions를 불러오지 못했습니다: {err}"
            ));
            cache::load_catalog()
                .ok()
                .flatten()
                .map(|prev| {
                    prev.addons
                        .into_iter()
                        .filter(|addon| addon.platform == "Blender Extensions")
                        .collect()
                })
                .unwrap_or_default()
        }
    };

    let mut addons =
        parser::parse_awesome_blender_markdown(&markdown, include_all_sections.unwrap_or(false));

    let mut existing_by_source: HashMap<String, String> = HashMap::new();
    let mut existing_stars: HashMap<String, u64> = HashMap::new();
    let mut existing_compat: HashMap<String, CompatibilityInfo> = HashMap::new();
    let mut existing_releases: HashMap<String, DownloadInfo> = HashMap::new();
    if let Ok(Some(prev)) = cache::load_catalog() {
        for item in prev.addons {
            if let Some(ko) = item.description_ko {
                if !ko.trim().is_empty() && !ko.starts_with("[자동 번역") {
                    existing_by_source.insert(item.description, ko);
                }
            }
            if let Some(ref repo) = item.github_repo {
                if let Some(stars) = item.github_stars {
                    existing_stars.insert(repo.to_lowercase(), stars);
                }
                if let Some(compat) = item.compatibility {
                    existing_compat.insert(repo.to_lowercase(), compat);
                }
                if let Some(info) = item.download_info {
                    if info
                        .release_tag
                        .as_deref()
                        .map(|tag| !tag.trim().is_empty())
                        .unwrap_or(false)
                    {
                        existing_releases.insert(repo.to_lowercase(), info);
                    }
                }
            }
        }
    }

    for addon in &mut addons {
        if let Some(date) = recent_map.get(&addon.name.to_lowercase()) {
            addon.is_recent = true;
            addon.added_date = Some(date.clone());
        }
        if let Some(ref repo) = addon.github_repo {
            let key = repo.to_lowercase();
            if let Some(&stars) = existing_stars.get(&key) {
                addon.github_stars = Some(stars);
            }
            if let Some(compat) = existing_compat.get(&key) {
                addon.compatibility = Some(compat.clone());
            }
            if let Some(info) = existing_releases.get(&key) {
                addon.download_info = Some(info.clone());
            }
        }
    }

    translator::populate_korean_descriptions(Some(&app), &mut addons, &existing_by_source).await;

    let mut name_to_idx: HashMap<String, usize> = HashMap::new();
    for (idx, a) in addons.iter().enumerate() {
        name_to_idx.insert(norm_name(&a.name), idx);
    }

    for mut ext in official_exts {
        let key = norm_name(&ext.name);
        if let Some(&existing_idx) = name_to_idx.get(&key) {
            let existing = &mut addons[existing_idx];
            if !existing.is_github {
                existing.download_info = ext.download_info.clone();
            }
            if existing.compatibility.is_none() {
                existing.compatibility = ext.compatibility.clone();
            }
            continue;
        }

        if let Some(ko) = translator::builtin_ko_description(&ext.name) {
            ext.description_ko = Some(ko.to_string());
        } else if let Some(prev_ko) = existing_by_source.get(&ext.description) {
            ext.description_ko = Some(translator::polish_korean_translation(prev_ko));
        }
        name_to_idx.insert(key, addons.len());
        addons.push(ext);
    }

    cache::replace_catalog(&addons, parser::DEFAULT_README_URL, warnings)
}

#[tauri::command]
async fn refresh_release_info(
    addons: Vec<Addon>,
    force: Option<bool>,
) -> Result<resolver::ReleaseRefreshBatch, String> {
    let resolved = resolver::refresh_release_info(&addons, force.unwrap_or(false)).await?;
    let _ = cache::mutate_catalog(|payload| {
        for (id, info) in &resolved.items {
            if let Some(item) = payload.addons.iter_mut().find(|addon| addon.id == *id) {
                item.download_info = Some(info.clone());
            }
        }
    });
    Ok(resolved)
}

#[tauri::command]
async fn resolve_addon_download(addon: Addon) -> Result<DownloadInfo, String> {
    if let Some(ref dl) = addon.download_info {
        if dl.strategy == "blender_extension" && dl.can_direct_download {
            return Ok(dl.clone());
        }
    }
    resolver::resolve_addon_download(&addon).await
}

#[tauri::command]
async fn fetch_addon_previews(addon: Addon) -> Result<Vec<String>, String> {
    resolver::fetch_addon_previews(&addon).await
}

#[tauri::command]
async fn fetch_release_notes(addon: Addon) -> Result<Option<ReleaseNotes>, String> {
    resolver::fetch_release_notes(&addon).await
}

#[tauri::command]
async fn fetch_custom_github_addon(
    repo_url: String,
    category: Option<String>,
) -> Result<Addon, String> {
    resolver::fetch_custom_github_addon(&repo_url, category).await
}

#[tauri::command]
async fn check_addon_compatibility(addon: Addon) -> Result<CompatibilityInfo, String> {
    if let Some(ref compat) = addon.compatibility {
        if compat.source_file.as_deref() == Some("extensions.blender.org API") {
            return Ok(compat.clone());
        }
    }

    let Some(repo) = addon
        .github_repo
        .clone()
        .or_else(|| parser::extract_github_repo(&addon.url))
    else {
        return Ok(CompatibilityInfo {
            min_blender_version: None,
            is_extension_42: addon.platform == "Blender Extensions",
            source_file: None,
            summary: if addon.platform == "Blender Extensions" {
                tr!("Listed on the official Blender 4.2+ Extensions platform", "Blender 4.2+ 공식 Extensions 플랫폼 등록 항목")
            } else {
                tr!("Third-party add-on (check supported versions on its official page)", "외부 사이트 애드온 (공식 페이지에서 지원 버전 확인)")
            },
        });
    };

    let info = resolver::check_github_compatibility(&repo).await?;

    let _ = cache::mutate_catalog(|payload| {
        if let Some(item) = payload.addons.iter_mut().find(|item| item.id == addon.id) {
            item.compatibility = Some(info.clone());
        }
    });

    Ok(info)
}

#[tauri::command]
async fn download_and_install_addon(
    app: AppHandle,
    addon: Addon,
    blender: Option<BlenderInstallation>,
    auto_install: bool,
) -> Result<(String, Option<InstallResult>), String> {
    let mut info = match addon.download_info.clone() {
        Some(dl) if dl.strategy == "blender_extension" && dl.can_direct_download => dl,
        Some(dl) if dl.strategy == "github_release" => {
            // Recheck the latest release so an update does not reuse a stale cached asset.
            resolver::resolve_addon_download(&addon).await.unwrap_or(dl)
        }
        _ => resolver::resolve_addon_download(&addon).await?,
    };

    if !info.can_direct_download {
        return Err(tr!("This external link doesn't support direct download.", "직접 다운로드가 지원되지 않는 외부 링크입니다."));
    }

    if auto_install {
        blender::ensure_blender_closed()?;
    }

    let dest_dir = cache::active_download_dir();

    let mut expected_hash = crate::integrity::expected_sha256(
        info.content_hash.as_deref(),
        &info.download_url,
    );
    if info.strategy == "blender_extension" && expected_hash.is_none() {
        if let Ok(exts) = extensions::fetch_official_extensions().await {
            if let Some(fresh) = exts.into_iter().find(|item| item.id == addon.id) {
                if let Some(dl) = fresh.download_info {
                    info = dl;
                    expected_hash = crate::integrity::expected_sha256(
                        info.content_hash.as_deref(),
                        &info.download_url,
                    );
                }
            }
        }
        if expected_hash.is_none() {
            return Err(tr!(
                "Could not verify the official extension download hash. Refresh the catalog and try again.",
                "공식 확장 다운로드 해시를 확인하지 못했습니다. 목록을 새로고침한 뒤 다시 시도해 주세요."
            ));
        }
    }
    let zip_path = resolver::download_zip_file(
        &app,
        &addon.id,
        &info.download_url,
        &dest_dir,
        info.asset_name.as_deref(),
        expected_hash.as_deref(),
    )
    .await?;

    let zip_str = zip_path.to_string_lossy().to_string();
    if !auto_install {
        let _ = app.emit(
            "download-progress",
            DownloadProgressEvent {
                addon_id: addon.id.clone(),
                downloaded: 100,
                total: Some(100),
                status: "done".to_string(),
            },
        );
        return Ok((zip_str, None));
    }

    let target_blender = blender.ok_or_else(|| {
        tr!("ZIP downloaded ({zip_str}), but no Blender version is selected to install into.", "ZIP 다운로드는 완료되었으나({zip_str}), 설치할 블렌더 버전이 선택되지 않았습니다.")
    })?;

    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            addon_id: addon.id.clone(),
            downloaded: 100,
            total: Some(100),
            status: "installing".to_string(),
        },
    );

    let install_res = tokio::task::spawn_blocking(move || {
        blender::install_addon_zip(&target_blender, &zip_path, true)
    })
    .await
    .map_err(|e| tr!("Install task failed: {e}", "설치 태스크 실행 실패: {e}"))?;

    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            addon_id: addon.id.clone(),
            downloaded: 100,
            total: Some(100),
            status: if install_res.success {
                "done".to_string()
            } else {
                "error".to_string()
            },
        },
    );

    Ok((zip_str, Some(install_res)))
}

#[tauri::command]
async fn install_local_zip(
    blender: BlenderInstallation,
    zip_path: String,
) -> Result<InstallResult, String> {
    tokio::task::spawn_blocking(move || {
        blender::install_addon_zip(&blender, std::path::Path::new(&zip_path), true)
    })
    .await
    .map_err(|e| tr!("ZIP install failed: {e}", "ZIP 설치 실패: {e}"))
}

#[tauri::command]
async fn list_installed_addons(
    blender: BlenderInstallation,
) -> Result<Vec<InstalledAddon>, String> {
    tokio::task::spawn_blocking(move || blender::list_installed_addons(&blender))
        .await
        .map_err(|e| tr!("Failed to list installed add-ons: {e}", "설치된 애드온 조회 실패: {e}"))?
}

#[tauri::command]
async fn toggle_installed_addon(
    blender: BlenderInstallation,
    module: String,
    enable: bool,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || blender::toggle_installed_addon(&blender, &module, enable))
        .await
        .map_err(|e| tr!("Failed to change add-on state: {e}", "애드온 상태 변경 실패: {e}"))?
}

#[tauri::command]
async fn apply_addon_profile(
    blender: BlenderInstallation,
    profile_name: String,
    enabled_modules: Vec<String>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        blender::apply_addon_profile(&blender, &profile_name, &enabled_modules)
    })
    .await
    .map_err(|e| tr!("Profile apply error: {e}", "프로필 적용 오류: {e}"))?
}

#[tauri::command]
async fn remove_installed_addon(
    blender: BlenderInstallation,
    module: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || blender::remove_installed_addon(&blender, &module))
        .await
        .map_err(|e| tr!("Failed to remove add-on: {e}", "애드온 삭제 실패: {e}"))?
}

#[tauri::command]
async fn open_addon_folder(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || blender::open_path_in_explorer(&path))
        .await
        .map_err(|e| tr!("Error opening folder: {e}", "폴더 열기 오류: {e}"))?
}

#[tauri::command]
async fn migrate_addons_between_blenders(
    source: BlenderInstallation,
    target: BlenderInstallation,
) -> Result<MigrationResult, String> {
    tokio::task::spawn_blocking(move || blender::migrate_addons_between_blenders(&source, &target))
        .await
        .map_err(|e| tr!("Migration error: {e}", "마이그레이션 실행 오류: {e}"))?
}

#[tauri::command]
async fn backup_blender_profile(blender: BlenderInstallation) -> Result<BackupResult, String> {
    let dest_dir = cache::default_backup_dir();
    tokio::task::spawn_blocking(move || blender::backup_blender_profile(&blender, &dest_dir))
        .await
        .map_err(|e| tr!("Backup error: {e}", "백업 실행 오류: {e}"))?
}

#[tauri::command]
async fn restore_blender_profile(
    blender: BlenderInstallation,
    backup_zip: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        blender::restore_blender_profile(&blender, std::path::Path::new(&backup_zip))
    })
    .await
    .map_err(|e| tr!("Restore error: {e}", "복원 실행 오류: {e}"))?
}

#[tauri::command]
async fn get_download_cache_stats() -> Result<DownloadCacheStats, String> {
    tokio::task::spawn_blocking(cache::get_download_cache_stats)
        .await
        .map_err(|e| tr!("Error reading the cache: {e}", "캐시 조회 오류: {e}"))?
}

#[tauri::command]
async fn clear_download_cache() -> Result<String, String> {
    tokio::task::spawn_blocking(cache::clear_download_cache)
        .await
        .map_err(|e| tr!("Error clearing the cache: {e}", "캐시 정리 오류: {e}"))?
}

#[tauri::command]
async fn launch_blender(blender: BlenderInstallation) -> Result<String, String> {
    tokio::task::spawn_blocking(move || blender::launch_blender(&blender))
        .await
        .map_err(|e| tr!("Blender launch task error: {e}", "블렌더 실행 태스크 오류: {e}"))?
}

#[tauri::command]
async fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err(tr!("Unsafe URL protocol (only http/https links can be opened).", "안전하지 않은 URL 프로토콜입니다 (http/https 링크만 열 수 있습니다)."));
    }
    app.opener()
        .open_url(trimmed, None::<&str>)
        .map_err(|e| tr!("Failed to open the browser: {e}", "외부 브라우저 열기 실패: {e}"))
}


#[tauri::command]
async fn list_language_packs() -> Result<Vec<LanguagePackStatus>, String> {
    tokio::task::spawn_blocking(cache::list_lang_pack_statuses)
        .await
        .map_err(|e| tr!("Error listing language packs: {e}", "언어팩 목록 조회 오류: {e}"))
}

#[tauri::command]
async fn load_language_pack(lang: String) -> Result<HashMap<String, String>, String> {
    tokio::task::spawn_blocking(move || cache::load_lang_pack(&lang))
        .await
        .map_err(|e| tr!("Error loading language pack: {e}", "언어팩 로드 오류: {e}"))?
}

#[tauri::command]
async fn delete_language_pack(lang: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || cache::delete_lang_pack(&lang))
        .await
        .map_err(|e| tr!("Error deleting language pack: {e}", "언어팩 삭제 오류: {e}"))?
}

#[tauri::command]
async fn download_language_pack(
    app: AppHandle,
    lang: String,
) -> Result<HashMap<String, String>, String> {
    if lang == "en" {
        return Ok(HashMap::new());
    }
    if TRANSLATING_ACTIVE
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return cache::load_lang_pack(&lang);
    }
    let _guard = TranslatingGuard;

    let mut pack = cache::load_lang_pack(&lang)?;
    let Some(payload) = cache::load_catalog()? else {
        return Ok(pack);
    };

    // For Korean, seed immediately from embedded curated dictionary + existing catalog translations
    if lang == "ko" {
        for addon in &payload.addons {
            if pack.contains_key(&addon.id) {
                continue;
            }
            if let Some(ko) = translator::builtin_ko_description(&addon.name) {
                pack.insert(addon.id.clone(), ko.to_string());
            } else if let Some(ref existing_ko) = addon.description_ko {
                if !existing_ko.trim().is_empty() && !existing_ko.starts_with("[자동 번역") {
                    pack.insert(addon.id.clone(), translator::polish_korean_translation(existing_ko));
                }
            }
        }
        let _ = cache::save_lang_pack(&lang, &pack);
    }

    let missing: Vec<(String, String)> = payload
        .addons
        .iter()
        .filter(|a| !a.description.trim().is_empty() && !pack.contains_key(&a.id))
        .map(|a| (a.id.clone(), a.description.clone()))
        .collect();

    let total = missing.len();
    if total == 0 {
        let _ = app.emit(
            "lang-pack-progress",
            LangPackProgressEvent {
                lang: lang.clone(),
                completed: 0,
                total: 0,
                done: true,
            },
        );
        return Ok(pack);
    }

    let mut completed = 0usize;
    let _ = app.emit(
        "lang-pack-progress",
        LangPackProgressEvent {
            lang: lang.clone(),
            completed: 0,
            total,
            done: false,
        },
    );

    for chunk in missing.chunks(30) {
        let translated = translator::translate_chunk_for_lang(chunk, &lang).await;
        if !translated.is_empty() {
            for (id, text) in &translated {
                pack.insert(id.clone(), text.clone());
            }
            let _ = cache::save_lang_pack(&lang, &pack);
            let _ = app.emit("lang-pack-entries", (&lang, &translated));
        }
        completed += chunk.len();
        let _ = app.emit(
            "lang-pack-progress",
            LangPackProgressEvent {
                lang: lang.clone(),
                completed,
                total,
                done: false,
            },
        );
        let _ = app.emit(
            "sync-status",
            format!("Language pack ({lang}) downloading... ({completed}/{total})"),
        );
    }

    let _ = cache::save_lang_pack(&lang, &pack);
    let _ = app.emit(
        "lang-pack-progress",
        LangPackProgressEvent {
            lang: lang.clone(),
            completed: total,
            total,
            done: true,
        },
    );
    Ok(pack)
}

#[tauri::command]
fn is_blender_running() -> Result<bool, String> {
    blender::is_blender_running()
}

#[tauri::command]
async fn check_app_update(repo: String) -> Result<AppUpdateInfo, String> {
    resolver::check_app_update(&repo).await
}

#[tauri::command]
async fn download_app_update(app: AppHandle) -> Result<String, String> {
    let settings = cache::load_settings();
    let repo = settings
        .release_repo
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(resolver::DEFAULT_RELEASE_REPO);
    let info = resolver::check_app_update(repo).await?;
    if !info.has_update {
        return Err(tr!(
            "You're on the latest version, so no installer was started.",
            "현재 최신 버전이라 설치 프로그램을 시작하지 않았습니다."
        ));
    }
    let download_url = info.download_url.ok_or_else(|| {
        tr!(
            "This release has no installer to download.",
            "이 릴리스에는 받을 설치 파일이 없습니다."
        )
    })?;
    let asset_name = info.asset_name.unwrap_or_else(|| "ABlend-Manager-setup.exe".to_string());
    let Some(content_hash) = info.content_hash.as_deref() else {
        return Err(tr!(
            "This release installer has no published SHA-256 hash, so it was not started.",
            "이 릴리스 설치 파일에는 공개된 SHA-256 해시가 없어 실행하지 않았습니다."
        ));
    };
    let message = resolver::download_app_update(&download_url, &asset_name, content_hash).await?;
    app.exit(0);
    Ok(message)
}

#[tauri::command]
async fn detect_blenders() -> Result<Vec<BlenderInstallation>, String> {
    tokio::task::spawn_blocking(blender::detect_blender_installations)
        .await
        .map_err(|e| tr!("Blender detection failed: {e}", "블렌더 감지 실패: {e}"))
}

#[tauri::command]
async fn inspect_blender_path(path: String) -> Result<Option<BlenderInstallation>, String> {
    tokio::task::spawn_blocking(move || {
        blender::inspect_blender_executable(std::path::Path::new(&path), "manual")
    })
    .await
    .map_err(|e| tr!("Blender path check failed: {e}", "블렌더 경로 검증 실패: {e}"))
}

#[tauri::command]
async fn get_settings() -> Result<AppSettings, String> {
    Ok(cache::settings_for_frontend())
}

#[tauri::command]
async fn update_settings(settings: AppSettings) -> Result<(), String> {
    cache::save_settings(&settings)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            load_cached_catalog,
            translate_missing_addons,
            translate_single_addon,
            fetch_category_popularity,
            refresh_catalog,
            resolve_addon_download,
            refresh_release_info,
            fetch_addon_previews,
            fetch_release_notes,
            fetch_custom_github_addon,
            check_addon_compatibility,
            download_and_install_addon,
            install_local_zip,
            list_installed_addons,
            toggle_installed_addon,
            apply_addon_profile,
            remove_installed_addon,
            open_addon_folder,
            migrate_addons_between_blenders,
            backup_blender_profile,
            restore_blender_profile,
            get_download_cache_stats,
            clear_download_cache,
            launch_blender,
            open_external_url,
            is_blender_running,
            check_app_update,
            download_app_update,
            list_language_packs,
            load_language_pack,
            download_language_pack,
            delete_language_pack,
            detect_blenders,
            inspect_blender_path,
            get_settings,
            update_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
