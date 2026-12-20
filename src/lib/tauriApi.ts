import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { currentLanguage, tr } from "./i18n";
import type {
  Addon,
  AppSettings,
  AppUpdateInfo,
  BackupResult,
  BlenderInstallation,
  CatalogPayload,
  CompatibilityInfo,
  DownloadCacheStats,
  DownloadInfo,
  DownloadProgressEvent,
  InstallResult,
  InstalledAddon,
  LangPackProgressEvent,
  LanguagePackStatus,
  MigrationResult,
  ReleaseNotes,
} from "../types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Installed app version (from tauri.conf.json), or null outside the desktop app. */
export async function getAppVersion(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await getVersion();
  } catch {
    return null;
  }
}

export async function loadInitialCatalog(): Promise<{
  payload: CatalogPayload;
  fromCache: boolean;
}> {
  if (isTauriRuntime()) {
    const cached = await invoke<CatalogPayload | null>("load_cached_catalog");
    if (cached && cached.addons.length > 0) {
      return { payload: cached, fromCache: true };
    }
  }
  const resp = await fetch("/sample_addons.json");
  if (!resp.ok) {
    throw new Error(tr(currentLanguage(), "Couldn't load the built-in sample catalog.", "기본 샘플 카탈로그를 불러올 수 없습니다."));
  }
  return { payload: (await resp.json()) as CatalogPayload, fromCache: false };
}

export async function translateSingleAddon(
  addonId: string,
  sourceText: string
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>("translate_single_addon", {
    addonId,
    sourceText,
  });
}

export async function translateMissingAddons(): Promise<CatalogPayload | null> {
  if (!isTauriRuntime()) return null;
  return invoke<CatalogPayload | null>("translate_missing_addons");
}

export async function fetchCategoryPopularity(
  category: string
): Promise<CatalogPayload | null> {
  if (!isTauriRuntime()) return null;
  return invoke<CatalogPayload | null>("fetch_category_popularity", { category });
}

export async function refreshCatalog(
  includeAllSections = false
): Promise<CatalogPayload> {
  if (!isTauriRuntime()) {
    throw new Error(tr(currentLanguage(), "Refreshing remote data only works in the desktop app.", "Tauri 데스크톱 환경에서만 원격 데이터 새로고침을 실행할 수 있습니다."));
  }
  return invoke<CatalogPayload>("refresh_catalog", { includeAllSections });
}

export async function refreshReleaseInfo(
  addons: Addon[],
  force = false
): Promise<{ items: Array<[string, DownloadInfo]>; rateLimited: boolean }> {
  if (!isTauriRuntime() || addons.length === 0) {
    return { items: [], rateLimited: false };
  }
  return invoke<{ items: Array<[string, DownloadInfo]>; rateLimited: boolean }>(
    "refresh_release_info",
    { addons, force }
  );
}

export async function resolveAddonDownload(addon: Addon): Promise<DownloadInfo> {
  if (!isTauriRuntime()) {
    throw new Error(tr(currentLanguage(), "The GitHub release API only works in the desktop app.", "Tauri 데스크톱 환경에서만 GitHub 릴리즈 API를 조회할 수 있습니다."));
  }
  return invoke<DownloadInfo>("resolve_addon_download", { addon });
}

export async function fetchAddonPreviews(addon: Addon): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  return invoke<string[]>("fetch_addon_previews", { addon });
}

export async function fetchReleaseNotes(addon: Addon): Promise<ReleaseNotes | null> {
  if (!isTauriRuntime()) return null;
  return invoke<ReleaseNotes | null>("fetch_release_notes", { addon });
}

export async function fetchCustomGithubAddon(
  repoUrl: string,
  category?: string
): Promise<Addon> {
  if (!isTauriRuntime()) {
    throw new Error(tr(currentLanguage(), "Adding GitHub repositories only works in the desktop app.", "Tauri 데스크톱 환경에서만 GitHub 저장소를 등록할 수 있습니다."));
  }
  return invoke<Addon>("fetch_custom_github_addon", {
    repoUrl,
    category: category ?? null,
  });
}

export async function checkAddonCompatibility(
  addon: Addon
): Promise<CompatibilityInfo> {
  if (!isTauriRuntime()) {
    return {
      minBlenderVersion: null,
      isExtension42: false,
      sourceFile: null,
      summary: tr(currentLanguage(), "GitHub compatibility is checked when running in the desktop app.", "데스크톱 앱에서 실행 시 GitHub 호환성을 조회합니다."),
    };
  }
  return invoke<CompatibilityInfo>("check_addon_compatibility", { addon });
}

export async function downloadAndInstallAddon(
  addon: Addon,
  blender: BlenderInstallation | null,
  autoInstall: boolean
): Promise<[string, InstallResult | null]> {
  if (!isTauriRuntime()) {
    throw new Error(tr(currentLanguage(), "Downloading and installing into Blender only works in the desktop app.", "Tauri 데스크톱 환경에서만 다운로드 및 블렌더 설치가 가능합니다."));
  }
  return invoke<[string, InstallResult | null]>("download_and_install_addon", {
    addon,
    blender,
    autoInstall,
  });
}

export async function installLocalZip(
  blender: BlenderInstallation,
  zipPath: string
): Promise<InstallResult> {
  if (!isTauriRuntime()) {
    throw new Error(tr(currentLanguage(), "ZIP install only works in the desktop app.", "Tauri 데스크톱 환경에서만 ZIP 설치가 가능합니다."));
  }
  return invoke<InstallResult>("install_local_zip", { blender, zipPath });
}

export async function listInstalledAddons(
  blender: BlenderInstallation
): Promise<InstalledAddon[]> {
  if (!isTauriRuntime()) return [];
  return invoke<InstalledAddon[]>("list_installed_addons", { blender });
}

export async function toggleInstalledAddon(
  blender: BlenderInstallation,
  module: string,
  enable: boolean
): Promise<string> {
  return invoke<string>("toggle_installed_addon", { blender, module, enable });
}

export async function applyAddonProfile(
  blender: BlenderInstallation,
  profileName: string,
  enabledModules: string[]
): Promise<string> {
  return invoke<string>("apply_addon_profile", {
    blender,
    profileName,
    enabledModules,
  });
}

export async function removeInstalledAddon(
  blender: BlenderInstallation,
  module: string
): Promise<string> {
  return invoke<string>("remove_installed_addon", { blender, module });
}

export async function openAddonFolder(path: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(tr(currentLanguage(), "Opening folders only works in the desktop app.", "Tauri 데스크톱 환경에서만 폴더를 열 수 있습니다."));
  }
  return invoke<string>("open_addon_folder", { path });
}

export async function migrateAddonsBetweenBlenders(
  source: BlenderInstallation,
  target: BlenderInstallation
): Promise<MigrationResult> {
  if (!isTauriRuntime()) {
    throw new Error(tr(currentLanguage(), "Add-on migration only works in the desktop app.", "Tauri 데스크톱 환경에서만 애드온 마이그레이션을 실행할 수 있습니다."));
  }
  return invoke<MigrationResult>("migrate_addons_between_blenders", {
    source,
    target,
  });
}

export async function backupBlenderProfile(
  blender: BlenderInstallation
): Promise<BackupResult> {
  if (!isTauriRuntime()) {
    throw new Error(tr(currentLanguage(), "Creating backups only works in the desktop app.", "Tauri 데스크톱 환경에서만 백업을 생성할 수 있습니다."));
  }
  return invoke<BackupResult>("backup_blender_profile", { blender });
}

export async function restoreBlenderProfile(
  blender: BlenderInstallation,
  backupZip: string
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(tr(currentLanguage(), "Restoring backups only works in the desktop app.", "Tauri 데스크톱 환경에서만 백업을 복원할 수 있습니다."));
  }
  return invoke<string>("restore_blender_profile", { blender, backupZip });
}

export async function getDownloadCacheStats(): Promise<DownloadCacheStats> {
  if (!isTauriRuntime()) {
    return { dirPath: "", fileCount: 0, totalBytes: 0 };
  }
  return invoke<DownloadCacheStats>("get_download_cache_stats");
}

export async function clearDownloadCache(): Promise<string> {
  if (!isTauriRuntime()) {
    return tr(currentLanguage(), "Clearing the cache only works in the desktop app.", "데스크톱 환경에서만 캐시를 정리할 수 있습니다.");
  }
  return invoke<string>("clear_download_cache");
}

export async function launchBlender(
  blender: BlenderInstallation
): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(tr(currentLanguage(), "Launching Blender only works in the desktop app.", "Tauri 데스크톱 환경에서만 블렌더를 실행할 수 있습니다."));
  }
  return invoke<string>("launch_blender", { blender });
}

export async function pickFileDialog(
  title: string,
  filters: Array<{ name: string; extensions: string[] }>
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const result = await openDialog({
    title,
    multiple: false,
    directory: false,
    filters,
  });
  return typeof result === "string" ? result : null;
}

export async function pickFolderDialog(title: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const result = await openDialog({
    title,
    multiple: false,
    directory: true,
  });
  return typeof result === "string" ? result : null;
}

export async function openExternalUrl(url: string): Promise<void> {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error(tr(currentLanguage(), "Only http or https links can be opened.", "http 또는 https 링크만 열 수 있습니다."));
  }
  if (isTauriRuntime()) {
    await invoke("open_external_url", { url: trimmed });
  } else {
    window.open(trimmed, "_blank", "noopener,noreferrer");
  }
}

export async function checkAppUpdate(repo: string): Promise<AppUpdateInfo> {
  if (!isTauriRuntime()) {
    return {
      currentVersion: "1.0.0",
      latestVersion: null,
      hasUpdate: false,
      releaseUrl: null,
      notes: null,
      message: tr(currentLanguage(), "GitHub releases are checked when running in the desktop app.", "데스크톱 앱에서 실행 시 GitHub 릴리즈를 확인합니다."),
      downloadUrl: null,
      assetName: null,
    };
  }
  return invoke<AppUpdateInfo>("check_app_update", { repo });
}

export async function downloadAppUpdate(): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error(tr(currentLanguage(), "App updates only work in the desktop app.", "데스크톱 앱에서만 업데이트를 설치할 수 있습니다."));
  }
  return invoke<string>("download_app_update");
}

export async function detectBlenders(): Promise<BlenderInstallation[]> {
  if (!isTauriRuntime()) return [];
  return invoke<BlenderInstallation[]>("detect_blenders");
}

export async function inspectBlenderPath(
  path: string
): Promise<BlenderInstallation | null> {
  if (!isTauriRuntime()) return null;
  return invoke<BlenderInstallation | null>("inspect_blender_path", { path });
}

export async function getSettings(): Promise<AppSettings> {
  if (!isTauriRuntime()) {
    return {
      manualBlenders: [],
      selectedBlenderPath: null,
      downloadDir: null,
      preferKorean: false,
      favorites: [],
      githubToken: null,
      seenRecentIds: [],
      theme: "light",
      collections: {},
      addonNotes: {},
      customAddons: [],
      addonProfiles: [],
      recentViewedIds: [],
      activityHistory: [],
      releaseRepo: null,
      onboardingCompleted: false,
      language: "en",
      hasGithubToken: false,
      githubTokenUnreadable: false,
    };
  }
  const loaded = await invoke<AppSettings>("get_settings");
  return {
    ...loaded,
    favorites: loaded.favorites ?? [],
    githubToken: null,
    hasGithubToken: Boolean(loaded.hasGithubToken),
    githubTokenUnreadable: Boolean(loaded.githubTokenUnreadable),
    seenRecentIds: loaded.seenRecentIds ?? [],
    theme: loaded.theme === "dark" ? "dark" : "light",
    collections: loaded.collections ?? {},
    addonNotes: loaded.addonNotes ?? {},
    customAddons: loaded.customAddons ?? [],
    addonProfiles: loaded.addonProfiles ?? [],
    recentViewedIds: loaded.recentViewedIds ?? [],
    activityHistory: loaded.activityHistory ?? [],
    releaseRepo: loaded.releaseRepo ?? null,
    onboardingCompleted: Boolean(loaded.onboardingCompleted),
    language: loaded.language || (loaded.preferKorean ? "ko" : "en"),
  };
}

export async function updateSettings(settings: AppSettings): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("update_settings", { settings });
}

export async function listenDownloadProgress(
  handler: (event: DownloadProgressEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<DownloadProgressEvent>("download-progress", (e) => {
    handler(e.payload);
  });
}

export async function listenSyncStatus(
  handler: (message: string) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>("sync-status", (e) => {
    handler(e.payload);
  });
}

export async function listenAddonsTranslated(
  handler: (pairs: Array<[string, string]>) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<Array<[string, string]>>("addons-translated", (e) => {
    handler(e.payload);
  });
}

export async function listenFileDrop(handlers: {
  onHover: (active: boolean) => void;
  onDrop: (paths: string[]) => void;
}): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type === "over" || event.payload.type === "enter") {
      handlers.onHover(true);
    } else if (event.payload.type === "drop") {
      handlers.onHover(false);
      handlers.onDrop(event.payload.paths);
    } else {
      handlers.onHover(false);
    }
  });
}


export async function listLanguagePacks(): Promise<LanguagePackStatus[]> {
  if (!isTauriRuntime()) return [];
  return invoke<LanguagePackStatus[]>("list_language_packs");
}

export async function loadLanguagePack(
  lang: string
): Promise<Record<string, string>> {
  if (!isTauriRuntime() || lang === "en") return {};
  return invoke<Record<string, string>>("load_language_pack", { lang });
}

export async function downloadLanguagePack(
  lang: string
): Promise<Record<string, string>> {
  if (!isTauriRuntime() || lang === "en") return {};
  return invoke<Record<string, string>>("download_language_pack", { lang });
}

export async function deleteLanguagePack(lang: string): Promise<void> {
  if (!isTauriRuntime() || lang === "en") return;
  await invoke("delete_language_pack", { lang });
}

export async function listenLangPackProgress(
  handler: (ev: LangPackProgressEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<LangPackProgressEvent>("lang-pack-progress", (e) => {
    handler(e.payload);
  });
}

export async function listenLangPackEntries(
  handler: (payload: [string, Array<[string, string]>]) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<[string, Array<[string, string]>]>("lang-pack-entries", (e) => {
    handler(e.payload);
  });
}

export async function isBlenderRunning(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    return await invoke<boolean>("is_blender_running");
  } catch {
    return false;
  }
}
