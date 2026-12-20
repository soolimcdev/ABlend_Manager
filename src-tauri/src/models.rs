use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadInfo {
    pub strategy: String, // "github_release" | "github_branch" | "external" | "blender_extension"
    pub download_url: String,
    pub platform: String,
    pub release_tag: Option<String>,
    pub asset_name: Option<String>,
    pub default_branch: Option<String>,
    pub can_direct_download: bool,
    pub note: String,
    /// Expected SHA-256 of the download, when the source publishes one (`sha256:` prefix optional).
    #[serde(default)]
    pub content_hash: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompatibilityInfo {
    pub min_blender_version: Option<String>,
    pub is_extension_42: bool,
    pub source_file: Option<String>,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseNotes {
    pub tag: String,
    pub title: String,
    pub published_at: Option<String>,
    pub body: String,
    pub html_url: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Addon {
    pub id: String,
    pub section: String,
    pub category: String,
    pub subcategory: String,
    pub name: String,
    pub description: String,
    pub url: String,
    pub is_paid: bool,
    pub is_github: bool,
    pub github_repo: Option<String>,
    pub platform: String,
    #[serde(default)]
    pub extra_links: HashMap<String, String>,
    pub description_ko: Option<String>,
    pub download_info: Option<DownloadInfo>,
    #[serde(default)]
    pub github_stars: Option<u64>,
    #[serde(default)]
    pub release_downloads: Option<u64>,
    #[serde(default)]
    pub is_recent: bool,
    #[serde(default)]
    pub added_date: Option<String>,
    #[serde(default)]
    pub compatibility: Option<CompatibilityInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogPayload {
    pub schema_version: u32,
    pub updated_at: String,
    pub source_url: String,
    pub count: usize,
    pub addons: Vec<Addon>,
    #[serde(default)]
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlenderInstallation {
    pub version: String,
    pub executable_path: String,
    pub config_dir: Option<String>,
    pub source: String, // "auto" | "manual" | "path"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledAddon {
    pub module: String,
    pub name: String,
    pub version: String,
    pub enabled: bool,
    pub category: String,
    pub is_user_addon: bool,
    #[serde(default)]
    pub install_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    pub success: bool,
    pub message: String,
    pub blender_version: String,
    pub zip_path: String,
    pub installed_modules: Vec<String>,
    pub stdout: String,
    pub stderr: String,
    pub returncode: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationResult {
    pub copied_count: usize,
    pub skipped_count: usize,
    pub failed: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupResult {
    pub zip_path: String,
    pub file_count: usize,
    pub total_bytes: u64,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguagePackStatus {
    pub code: String,
    pub label: String,
    pub native_label: String,
    pub installed: bool,
    pub entry_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LangPackProgressEvent {
    pub lang: String,
    pub completed: usize,
    pub total: usize,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateInfo {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub has_update: bool,
    pub release_url: Option<String>,
    pub notes: Option<String>,
    pub message: String,
    #[serde(default)]
    pub download_url: Option<String>,
    #[serde(default)]
    pub asset_name: Option<String>,
    #[serde(default)]
    pub content_hash: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadCacheStats {
    pub dir_path: String,
    pub file_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddonProfile {
    pub name: String,
    pub enabled_modules: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub timestamp: String,
    pub action: String, // "install" | "update" | "remove" | "migrate" | "profile" | "backup"
    pub addon_name: String,
    pub addon_id: Option<String>,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEvent {
    pub addon_id: String,
    pub downloaded: u64,
    pub total: Option<u64>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub manual_blenders: Vec<BlenderInstallation>,
    pub selected_blender_path: Option<String>,
    pub download_dir: Option<String>,
    #[serde(default)]
    pub prefer_korean: bool,
    #[serde(default)]
    pub favorites: Vec<String>,
    #[serde(default)]
    pub github_token: Option<String>,
    #[serde(default)]
    pub has_github_token: bool,
    #[serde(default)]
    pub github_token_unreadable: bool,
    #[serde(default)]
    pub seen_recent_ids: Vec<String>,
    #[serde(default)]
    pub theme: Option<String>,
    #[serde(default)]
    pub collections: HashMap<String, Vec<String>>,
    #[serde(default)]
    pub addon_notes: HashMap<String, String>,
    #[serde(default)]
    pub custom_addons: Vec<Addon>,
    #[serde(default)]
    pub addon_profiles: Vec<AddonProfile>,
    #[serde(default)]
    pub recent_viewed_ids: Vec<String>,
    #[serde(default)]
    pub activity_history: Vec<HistoryEntry>,
    #[serde(default)]
    pub release_repo: Option<String>,
    #[serde(default)]
    pub onboarding_completed: bool,
    #[serde(default = "default_lang_en")]
    pub language: String,
}

fn default_lang_en() -> String {
    "en".to_string()
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            manual_blenders: Vec::new(),
            selected_blender_path: None,
            download_dir: None,
            prefer_korean: false,
            favorites: Vec::new(),
            github_token: None,
            has_github_token: false,
            github_token_unreadable: false,
            seen_recent_ids: Vec::new(),
            theme: Some("light".to_string()),
            collections: HashMap::new(),
            addon_notes: HashMap::new(),
            custom_addons: Vec::new(),
            addon_profiles: Vec::new(),
            recent_viewed_ids: Vec::new(),
            activity_history: Vec::new(),
            release_repo: None,
            onboarding_completed: false,
            language: "en".to_string(),
        }
    }
}
