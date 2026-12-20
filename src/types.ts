/** Outcome of a user action, so callers don't have to guess success from message text. */
export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface DownloadInfo {
  strategy: "github_release" | "github_branch" | "external" | "blender_extension" | string;
  downloadUrl: string;
  platform: string;
  releaseTag?: string | null;
  assetName?: string | null;
  defaultBranch?: string | null;
  canDirectDownload: boolean;
  note: string;
  contentHash?: string | null;
}

export interface CompatibilityInfo {
  minBlenderVersion?: string | null;
  isExtension42: boolean;
  sourceFile?: string | null;
  summary: string;
}

export interface ReleaseNotes {
  tag: string;
  title: string;
  publishedAt?: string | null;
  body: string;
  htmlUrl: string;
}

export interface Addon {
  id: string;
  section: string;
  category: string;
  subcategory: string;
  name: string;
  description: string;
  url: string;
  isPaid: boolean;
  isGithub: boolean;
  githubRepo?: string | null;
  platform: string;
  extraLinks: Record<string, string>;
  descriptionKo?: string | null;
  downloadInfo?: DownloadInfo | null;
  githubStars?: number | null;
  releaseDownloads?: number | null;
  isRecent?: boolean;
  addedDate?: string | null;
  compatibility?: CompatibilityInfo | null;
}

export interface CatalogPayload {
  schemaVersion: number;
  updatedAt: string;
  sourceUrl: string;
  count: number;
  addons: Addon[];
  warnings?: string[];
}

export interface BlenderInstallation {
  version: string;
  executablePath: string;
  configDir?: string | null;
  source: "auto" | "manual" | "path" | string;
}

export interface InstalledAddon {
  module: string;
  name: string;
  version: string;
  enabled: boolean;
  category: string;
  isUserAddon: boolean;
  installPath?: string | null;
}

export interface InstallResult {
  success: boolean;
  message: string;
  blenderVersion: string;
  zipPath: string;
  installedModules: string[];
  stdout: string;
  stderr: string;
  returncode: number;
}

export interface MigrationResult {
  copiedCount: number;
  skippedCount: number;
  failed: string[];
  message: string;
}

export interface BackupResult {
  zipPath: string;
  fileCount: number;
  totalBytes: number;
  message: string;
}

export interface LanguagePackStatus {
  code: string;
  label: string;
  nativeLabel: string;
  installed: boolean;
  entryCount: number;
}

export interface LangPackProgressEvent {
  lang: string;
  completed: number;
  total: number;
  done: boolean;
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion?: string | null;
  hasUpdate: boolean;
  releaseUrl?: string | null;
  notes?: string | null;
  message: string;
  downloadUrl?: string | null;
  contentHash?: string | null;
  assetName?: string | null;
}

export interface DownloadCacheStats {
  dirPath: string;
  fileCount: number;
  totalBytes: number;
}

export interface AddonProfile {
  name: string;
  enabledModules: string[];
}

export interface HistoryEntry {
  timestamp: string;
  action: string;
  addonName: string;
  addonId?: string | null;
  detail: string;
}

export interface DownloadProgressEvent {
  addonId: string;
  downloaded: number;
  total?: number | null;
  status: string;
}

export interface TaskQueueItem {
  id: string;
  addonId: string;
  name: string;
  status: "queued" | "downloading" | "installing" | "done" | "error";
  downloaded?: number;
  total?: number | null;
  message?: string;
}

export interface AppSettings {
  manualBlenders: BlenderInstallation[];
  selectedBlenderPath?: string | null;
  downloadDir?: string | null;
  preferKorean: boolean;
  favorites: string[];
  githubToken?: string | null;
  hasGithubToken?: boolean;
  githubTokenUnreadable?: boolean;
  seenRecentIds: string[];
  theme?: "light" | "dark" | null;
  collections: Record<string, string[]>;
  addonNotes: Record<string, string>;
  customAddons: Addon[];
  addonProfiles: AddonProfile[];
  recentViewedIds: string[];
  activityHistory: HistoryEntry[];
  releaseRepo?: string | null;
  onboardingCompleted?: boolean;
  language: string;
}

export type SortMode = "popular" | "recent" | "name" | "default";
