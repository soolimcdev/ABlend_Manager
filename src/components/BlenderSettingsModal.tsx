import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArrowRightLeft,
  ArrowUpRight,
  DownloadCloud,
  FolderOpen,
  HardDrive,
  PlusCircle,
  RotateCcw,
  Trash2,
} from "lucide-react";
import {
  downloadAppUpdate,
  getAppVersion,
  getDownloadCacheStats,
  pickFileDialog,
  pickFolderDialog,
} from "../lib/tauriApi";
import { getUiStrings, SUPPORTED_LANGUAGES, tr } from "../lib/i18n";
import type { ActionResult, Addon, AppUpdateInfo, BlenderInstallation, DownloadCacheStats, LangPackProgressEvent, LanguagePackStatus } from "../types";

interface BlenderSettingsModalProps {
  open: boolean;
  activeBlender: BlenderInstallation | null;
  detected: BlenderInstallation[];
  manual: BlenderInstallation[];
  githubToken: string;
  githubTokenUnreadable?: boolean;
  customAddons: Addon[];
  language: string;
  languagePacks: LanguagePackStatus[];
  langPackProgress: LangPackProgressEvent | null;
  onSelectLanguage: (lang: string) => Promise<void>;
  onDownloadLanguagePack: (lang: string) => Promise<void>;
  onDeleteLanguagePack: (lang: string) => Promise<void>;
  releaseRepo: string;
  appUpdateInfo?: AppUpdateInfo | null;
  onDismissAppUpdate?: () => void;
  onCheckAppUpdate: (repo: string) => Promise<AppUpdateInfo>;
  onOpenExternal: (url: string) => void;
  onSaveGithubToken: (token: string) => Promise<void>;
  onAddManualPath: (executablePath: string) => Promise<string | null>;
  onRemoveManualPath: (executablePath: string) => void;
  onInstallLocalZipPath: (zipPath: string) => Promise<ActionResult>;
  onMigrateAddons: (
    source: BlenderInstallation,
    target: BlenderInstallation
  ) => Promise<string>;
  onAddCustomGithubAddon: (repoUrl: string, category: string) => Promise<ActionResult>;
  onRemoveCustomAddon: (addonId: string) => Promise<void>;
  onBackupBlender: () => Promise<string>;
  onRestoreBlender: (zipPath: string) => Promise<string>;
  onChangeDownloadDir: (dirPath: string) => Promise<void>;
  onClearDownloadCache: () => Promise<string>;
  onOpenFolder: (path: string) => Promise<void>;
  onRedetect: () => void;
  onClose: () => void;
}

const CUSTOM_CATEGORIES = [
  "Modeling",
  "Workflow, UI & Utilities",
  "Animation",
  "Texture/UV",
  "Lighting, Camera & Video",
  "Generator/Builder",
  "Pipeline, I/O & 3D Scanning",
  "Simulation/Physics",
  "Render Engine",
  "GameDev",
];

export function BlenderSettingsModal({
  open,
  activeBlender,
  detected,
  manual,
  githubToken,
  githubTokenUnreadable = false,
  customAddons,
  language,
  languagePacks,
  langPackProgress,
  onSelectLanguage,
  onDownloadLanguagePack,
  onDeleteLanguagePack,
  releaseRepo,
  appUpdateInfo = null,
  onDismissAppUpdate,
  onCheckAppUpdate,
  onOpenExternal,
  onSaveGithubToken,
  onAddManualPath,
  onRemoveManualPath,
  onInstallLocalZipPath,
  onMigrateAddons,
  onAddCustomGithubAddon,
  onRemoveCustomAddon,
  onBackupBlender,
  onRestoreBlender,
  onChangeDownloadDir,
  onClearDownloadCache,
  onOpenFolder,
  onRedetect,
  onClose,
}: BlenderSettingsModalProps) {
  const [inputPath, setInputPath] = useState("");
  const [zipPathInput, setZipPathInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [tokenSavedMsg, setTokenSavedMsg] = useState("");
  const [tokenMsgError, setTokenMsgError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zipMsg, setZipMsg] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const [sourcePath, setSourcePath] = useState("");
  const [targetPath, setTargetPath] = useState("");
  const [migrating, setMigrating] = useState(false);
  const [migrateMsg, setMigrateMsg] = useState<string | null>(null);

  const [customUrl, setCustomUrl] = useState("");
  const [customCat, setCustomCat] = useState("Workflow, UI & Utilities");
  const [addingCustom, setAddingCustom] = useState(false);
  const [customMsg, setCustomMsg] = useState<string | null>(null);

  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [pendingRestoreZip, setPendingRestoreZip] = useState<string | null>(null);

  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [updateErr, setUpdateErr] = useState<string | null>(null);

  const [cacheStats, setCacheStats] = useState<DownloadCacheStats | null>(null);
  const [cacheMsg, setCacheMsg] = useState<string | null>(null);

  const allBlenders = useMemo(() => {
    const seen = new Set<string>();
    const list: BlenderInstallation[] = [];
    for (const b of [...detected, ...manual]) {
      if (!seen.has(b.executablePath)) {
        seen.add(b.executablePath);
        list.push(b);
      }
    }
    return list;
  }, [detected, manual]);

  async function reloadCacheStats() {
    try {
      const stats = await getDownloadCacheStats();
      setCacheStats(stats);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    setTokenInput("");
    setPendingRestoreZip(null);
    if (open) {
      void reloadCacheStats();
    }
  }, [githubToken, open]);

  useEffect(() => {
    if (!open || appVersion) return;
    void getAppVersion().then(setAppVersion);
  }, [open, appVersion]);

  useEffect(() => {
    if (allBlenders.length >= 2) {
      if (!sourcePath || !allBlenders.some((b) => b.executablePath === sourcePath)) {
        setSourcePath(allBlenders[1].executablePath);
      }
      if (!targetPath || !allBlenders.some((b) => b.executablePath === targetPath)) {
        setTargetPath(allBlenders[0].executablePath);
      }
    }
  }, [allBlenders, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const ui = getUiStrings(language);

  async function handleBrowseBlender() {
    const picked = await pickFileDialog(tr(language, "Select the Blender executable", "Blender 실행 파일 선택"), [
      { name: "Blender Executable", extensions: ["exe", "app", "*"] },
    ]);
    if (picked) {
      setInputPath(picked);
      setError(null);
    }
  }

  async function handleBrowseZip() {
    const picked = await pickFileDialog(tr(language, "Select a Blender add-on ZIP to install", "설치할 블렌더 애드온 ZIP 파일 선택"), [
      { name: "ZIP Archive", extensions: ["zip"] },
    ]);
    if (picked) {
      setZipPathInput(picked);
      setZipMsg(null);
    }
  }

  async function handleAdd() {
    const trimmed = inputPath.trim();
    if (!trimmed) return;
    setChecking(true);
    setError(null);
    const err = await onAddManualPath(trimmed);
    setChecking(false);
    if (err) {
      setError(err);
    } else {
      setInputPath("");
    }
  }

  async function handleSaveToken() {
    const token = tokenInput.trim();
    if (!token) {
      setTokenMsgError(true);
      setTokenSavedMsg(tr(language, "Enter a token to save it. Use Remove Token to delete the saved one.", "저장할 토큰을 입력해 주세요. 저장된 토큰은 토큰 삭제로 지울 수 있습니다."));
      return;
    }
    try {
      await onSaveGithubToken(token);
    } catch (err) {
      setTokenMsgError(true);
      setTokenSavedMsg(String(err instanceof Error ? err.message : err));
      return;
    }
    setTokenInput("");
    setTokenMsgError(false);
    setTokenSavedMsg(tr(language, "GitHub token saved.", "GitHub 토큰이 저장되었습니다."));
    setTimeout(() => setTokenSavedMsg(""), 3000);
  }

  async function handleManualZipInstall() {
    const trimmed = zipPathInput.trim().replace(/^"|"$/g, "");
    if (!trimmed) return;
    setChecking(true);
    setZipMsg(null);
    const res = await onInstallLocalZipPath(trimmed);
    setChecking(false);
    setZipMsg(res.message);
    if (res.ok) setZipPathInput("");
  }

  async function handleRunMigration() {
    const src = allBlenders.find((b) => b.executablePath === sourcePath);
    const dst = allBlenders.find((b) => b.executablePath === targetPath);
    if (!src || !dst) return;
    if (src.executablePath === dst.executablePath) {
      setMigrateMsg(tr(language, "Choose different source and target Blender versions.", "원본과 대상 블렌더 버전을 서로 다르게 선택해 주세요."));
      return;
    }
    setMigrating(true);
    setMigrateMsg(null);
    try {
      const msg = await onMigrateAddons(src, dst);
      setMigrateMsg(msg);
    } finally {
      setMigrating(false);
    }
  }

  async function handleAddCustom() {
    const trimmed = customUrl.trim();
    if (!trimmed) return;
    setAddingCustom(true);
    setCustomMsg(null);
    try {
      const res = await onAddCustomGithubAddon(trimmed, customCat);
      setCustomMsg(res.message);
      if (res.ok) setCustomUrl("");
    } finally {
      setAddingCustom(false);
    }
  }

  async function handleRunBackup() {
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      const msg = await onBackupBlender();
      setBackupMsg(msg);
    } finally {
      setBackupBusy(false);
    }
  }

  async function handlePickRestoreZip() {
    const picked = await pickFileDialog(tr(language, "Select a Blender backup ZIP to restore", "복원할 블렌더 백업 ZIP 파일 선택"), [
      { name: "Backup ZIP", extensions: ["zip"] },
    ]);
    if (picked) {
      setPendingRestoreZip(picked);
      setBackupMsg(null);
    }
  }

  async function handleConfirmRestore() {
    if (!pendingRestoreZip) return;
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      const msg = await onRestoreBlender(pendingRestoreZip);
      setBackupMsg(msg);
      setPendingRestoreZip(null);
    } catch (err) {
      setBackupMsg(tr(language, `Restore failed: ${String(err)}`, `복원 실패: ${String(err)}`));
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleCheckUpdateClick() {
    setCheckingUpdate(true);
    setUpdateErr(null);
    try {
      // Empty repo → backend falls back to the official release repository.
      const info = await onCheckAppUpdate(releaseRepo.trim());
      setUpdateInfo(info);
    } catch (err) {
      setUpdateErr(String(err));
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handlePickDownloadDir() {
    const folder = await pickFolderDialog(tr(language, "Select the ZIP download cache folder", "ZIP 다운로드 캐시 폴더 선택"));
    if (!folder) return;
    await onChangeDownloadDir(folder);
    await reloadCacheStats();
    setCacheMsg(tr(language, `Download folder changed: ${folder}`, `다운로드 폴더가 변경되었습니다: ${folder}`));
  }

  async function handleClearCache() {
    const msg = await onClearDownloadCache();
    setCacheMsg(msg);
    await reloadCacheStats();
  }

  const cacheMb = cacheStats
    ? (cacheStats.totalBytes / (1024 * 1024)).toFixed(1)
    : "0.0";

  const installedPackCount = languagePacks.filter((p) => p.code !== "en" && p.installed).length;
  const switchingLang =
    langPackProgress !== null && langPackProgress.lang === language && !langPackProgress.done;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-wide settings-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{ui.settingsTitle}</h3>
          <button type="button" className="btn-icon" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="settings-modal-body">

        {/* 1. App version & update check */}
        <section className="settings-section">
          <h4>{tr(language, "App Version", "앱 버전")}</h4>
          <div className="settings-version-row">
            <div className="settings-version-text">
              ABlend Manager
              {(appVersion ?? updateInfo?.currentVersion) && (
                <strong> v{appVersion ?? updateInfo?.currentVersion}</strong>
              )}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm btn-with-icon"
              disabled={checkingUpdate}
              onClick={() => void handleCheckUpdateClick()}
            >
              <DownloadCloud size={14} strokeWidth={1.9} />
              <span>
                {checkingUpdate
                  ? tr(language, "Checking...", "확인 중...")
                  : tr(language, "Check for Updates", "업데이트 확인")}
              </span>
            </button>
          </div>
          {appUpdateInfo?.hasUpdate && !updateInfo && (
            <div className="update-banner app-update-banner">
              <div className="update-banner-text">
                <span>
                  {tr(
                    language,
                    `ABlend Manager v${appUpdateInfo.latestVersion ?? ""} is available!`,
                    `ABlend Manager 새 버전(v${appUpdateInfo.latestVersion ?? ""})이 출시되었습니다.`
                  )}
                </span>
              </div>
              <div className="update-banner-actions">
                {appUpdateInfo.downloadUrl && appUpdateInfo.assetName && appUpdateInfo.contentHash ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setUpdateErr(null);
                      void downloadAppUpdate().catch((err) => {
                        setUpdateErr(String(err));
                      });
                    }}
                  >
                    {tr(language, "Install and restart", "받아서 설치")}
                  </button>
                ) : appUpdateInfo.releaseUrl ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onOpenExternal(appUpdateInfo.releaseUrl!)}
                  >
                    {tr(language, "Download Release", "새 버전 받기")}
                  </button>
                ) : null}
                {onDismissAppUpdate && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={onDismissAppUpdate}
                  >
                    {tr(language, "Dismiss", "닫기")}
                  </button>
                )}
              </div>
            </div>
          )}
          {updateErr && <div className="modal-error">{updateErr}</div>}
          {updateInfo && (
            <div className="modal-ok" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div>{updateInfo.message}</div>
              {updateInfo.hasUpdate && updateInfo.downloadUrl && updateInfo.contentHash ? (
                <div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setUpdateErr(null);
                      void downloadAppUpdate().catch((err) => {
                        setUpdateErr(String(err));
                      });
                    }}
                  >
                    {tr(language, "Install and restart", "받아서 설치")}
                  </button>
                </div>
              ) : updateInfo.hasUpdate && updateInfo.releaseUrl ? (
                <div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm btn-with-icon"
                    onClick={() => onOpenExternal(updateInfo.releaseUrl!)}
                  >
                    <span>{tr(language, "Open Download Page", "새 버전 다운로드 페이지 열기")}</span>
                    <ArrowUpRight size={13} strokeWidth={2} />
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </section>

        {/* 2. Language & language packs */}
        <section className="settings-section">
          <h4>{ui.langPackSectionTitle}</h4>
          <select
            className="select-input"
            value={language}
            disabled={switchingLang}
            onChange={(e) => void onSelectLanguage(e.target.value)}
          >
            {SUPPORTED_LANGUAGES.map((item) => (
              <option key={item.code} value={item.code}>
                {item.nativeName}
              </option>
            ))}
          </select>
          {switchingLang && langPackProgress && langPackProgress.total > 0 && (
            <div className="blender-path">
              {ui.downloadingPack} ({langPackProgress.completed}/{langPackProgress.total})
            </div>
          )}

          <details className="settings-collapsible">
            <summary>
              {tr(language, "Manage Language Packs", "언어팩 관리")}
              <span className="summary-meta">
                {tr(language, `${installedPackCount} installed`, `${installedPackCount}개 설치됨`)}
              </span>
            </summary>
            <div className="settings-collapsible-body">
              <p className="modal-hint">{ui.packDownloadNote}</p>
              <div className="lang-pack-list">
                {SUPPORTED_LANGUAGES.map((item) => {
                  const st = languagePacks.find((p) => p.code === item.code);
                  const isCurrent = language === item.code;
                  const isDownloading =
                    langPackProgress !== null &&
                    langPackProgress.lang === item.code &&
                    !langPackProgress.done;
                  return (
                    <div key={item.code} className="blender-row">
                      <div>
                        <strong>{item.nativeName}</strong>{" "}
                        <span className="version-chip">{item.code}</span>{" "}
                        {isCurrent && <span className="badge badge-installed">{ui.activeLang}</span>}
                        {item.code === "en" ? (
                          <span className="badge badge-free" style={{ marginLeft: 4 }}>
                            {ui.builtIn}
                          </span>
                        ) : st?.installed ? (
                          <span className="badge badge-free" style={{ marginLeft: 4 }}>
                            {ui.installedBadge} ({st.entryCount})
                          </span>
                        ) : (
                          <span className="badge badge-external" style={{ marginLeft: 4 }}>
                            {ui.notInstalledBadge}
                          </span>
                        )}
                        {isDownloading && langPackProgress && langPackProgress.total > 0 && (
                          <div className="blender-path">
                            {ui.downloadingPack} ({langPackProgress.completed}/{langPackProgress.total})
                          </div>
                        )}
                      </div>
                      <div className="installed-actions">
                        {item.code !== "en" && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={isDownloading}
                            onClick={() => void onDownloadLanguagePack(item.code)}
                          >
                            {isDownloading ? ui.downloadingPack : ui.downloadPack}
                          </button>
                        )}
                        {item.code !== "en" && st?.installed && (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={isDownloading}
                            onClick={() => void onDeleteLanguagePack(item.code)}
                          >
                            {ui.deletePack}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </details>
        </section>

        {/* 3. Blender versions & paths */}
        <section className="settings-section">
          <div className="settings-section-head">
            <h4>{tr(language, "Blender Versions & Paths", "블렌더 버전 및 경로")}</h4>
            <button type="button" className="btn btn-sm" onClick={onRedetect}>
              {ui.redetectBlender}
            </button>
          </div>
          <p className="modal-hint">
            {tr(
              language,
              "Blender installs found in the default OS locations. Add portable or custom builds by browsing to their executable.",
              "OS 기본 경로에서 감지된 블렌더 목록입니다. 포터블/커스텀 빌드는 실행 파일 경로를 찾아보기로 추가할 수 있습니다."
            )}
          </p>

          <div className="modal-list">
            {detected.length === 0 && manual.length === 0 ? (
              <div className="modal-empty">{tr(language, "No Blender found.", "감지된 블렌더가 없습니다.")}</div>
            ) : (
              <>
                {detected.map((b) => (
                  <div key={b.executablePath} className="blender-row">
                    <div>
                      <strong>[{tr(language, "Auto", "자동")}] Blender {b.version}</strong>
                      <div className="blender-path">{b.executablePath}</div>
                    </div>
                  </div>
                ))}
                {manual.map((b) => (
                  <div key={b.executablePath} className="blender-row">
                    <div>
                      <strong>[{tr(language, "Manual", "수동")}] Blender {b.version}</strong>
                      <div className="blender-path">{b.executablePath}</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onRemoveManualPath(b.executablePath)}
                    >
                      {tr(language, "Remove", "삭제")}
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>

          <div className="modal-add-row">
            <input
              type="text"
              className="search-input"
              value={inputPath}
              onChange={(e) => setInputPath(e.target.value)}
              placeholder={tr(language, "e.g. C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe", "예: C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe")}
            />
            <button
              type="button"
              className="btn btn-with-icon"
              onClick={() => void handleBrowseBlender()}
            >
              <FolderOpen size={14} strokeWidth={1.8} />
              <span>{tr(language, "Browse", "찾아보기")}</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={checking || !inputPath.trim()}
              onClick={handleAdd}
            >
              {checking ? tr(language, "Checking...", "확인 중...") : tr(language, "Add", "추가")}
            </button>
          </div>
          {error && <div className="modal-error">{error}</div>}
        </section>

        {/* 4. Custom GitHub add-on */}
        <section className="settings-section">
          <h4>{tr(language, "Add GitHub Add-on", "GitHub 애드온 직접 추가")}</h4>
          <p className="modal-hint">
            {tr(
              language,
              "Add a GitHub repository that isn't in the list (new or private) and it joins the catalog with the same one-click install and update checks.",
              "목록에 없는 최신 또는 개인 GitHub 저장소 URL을 등록하면 카탈로그에 추가되어 원클릭 설치와 업데이트 확인을 똑같이 사용할 수 있습니다."
            )}
          </p>
          <div className="modal-add-row">
            <input
              type="text"
              className="search-input"
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder={tr(language, "e.g. https://github.com/owner/repo or owner/repo", "예: https://github.com/owner/repo 또는 owner/repo")}
            />
            <select
              className="select-input"
              style={{ maxWidth: 165 }}
              value={customCat}
              onChange={(e) => setCustomCat(e.target.value)}
            >
              {CUSTOM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary btn-with-icon"
              disabled={addingCustom || !customUrl.trim()}
              onClick={() => void handleAddCustom()}
            >
              <PlusCircle size={14} strokeWidth={2} />
              <span>{addingCustom ? tr(language, "Fetching...", "조회 중...") : tr(language, "Add", "등록")}</span>
            </button>
          </div>
          {customMsg && <div className="modal-ok">{customMsg}</div>}
          {customAddons.length > 0 && (
            <div className="modal-list" style={{ marginTop: 8 }}>
              {customAddons.map((ca) => (
                <div key={ca.id} className="blender-row">
                  <div>
                    <strong>{ca.name}</strong>
                    <div className="blender-path">{ca.url}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => void onRemoveCustomAddon(ca.id)}
                  >
                    {tr(language, "Remove", "제거")}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 5. Backup & restore */}
        <section className="settings-section">
          <h4>{tr(language, "One-Click Blender Backup & Restore", "블렌더 애드온과 설정 원클릭 백업 및 복원")}</h4>
          <p className="modal-hint">
            {tr(
              language,
              `Back up or restore the user add-ons, official extensions and userpref.blend settings of the selected Blender (${activeBlender ? `Blender ${activeBlender.version}` : "none"}) as a dated ZIP.`,
              `현재 선택된 블렌더(${activeBlender ? `Blender ${activeBlender.version}` : "없음"})의 사용자 애드온, 공식 확장, userpref.blend 설정을 날짜별 ZIP으로 백업하거나 복원합니다.`
            )}
          </p>
          <div className="modal-add-row">
            <button
              type="button"
              className="btn btn-primary btn-with-icon"
              disabled={backupBusy || !activeBlender}
              onClick={() => void handleRunBackup()}
            >
              <Archive size={14} strokeWidth={1.9} />
              <span>{backupBusy ? tr(language, "Working...", "작업 중...") : tr(language, "Create Backup ZIP", "지금 백업 ZIP 만들기")}</span>
            </button>
            <button
              type="button"
              className="btn btn-with-icon"
              disabled={backupBusy || !activeBlender}
              onClick={() => void handlePickRestoreZip()}
            >
              <RotateCcw size={14} strokeWidth={1.9} />
              <span>{tr(language, "Restore from Backup ZIP", "백업 ZIP에서 복원")}</span>
            </button>
          </div>
          {pendingRestoreZip && (
            <div className="modal-error" style={{ marginTop: 8 }}>
              <div>
                <strong>{tr(language, "Warning:", "주의:")}</strong>{" "}
                {tr(
                  language,
                  "Restoring overwrites the current Blender's userpref.blend and add-on files with the selected backup.",
                  "복원을 실행하면 현재 블렌더의 userpref.blend 및 애드온 파일이 선택한 백업으로 덮어씌워집니다."
                )}
              </div>
              <div className="blender-path" style={{ margin: "4px 0 8px" }}>
                {tr(language, "Selected file", "선택 파일")}: {pendingRestoreZip}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={backupBusy}
                  onClick={() => void handleConfirmRestore()}
                >
                  {backupBusy ? tr(language, "Restoring...", "복원 중...") : tr(language, "Overwrite and restore", "덮어쓰고 복원 실행")}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={backupBusy}
                  onClick={() => setPendingRestoreZip(null)}
                >
                  {tr(language, "Cancel", "취소")}
                </button>
              </div>
            </div>
          )}
          {backupMsg && <div className="modal-ok">{backupMsg}</div>}
        </section>

        {/* 6. Migration */}
        <section className="settings-section">
          <h4>{tr(language, "Add-on Migration", "애드온 마이그레이션")}</h4>
          <p className="modal-hint">
            {tr(
              language,
              "Copy and enable the user add-ons and extensions from an older Blender version in a newer one, all at once.",
              "이전 블렌더 버전에 설치해둔 사용자 애드온과 확장을 새 블렌더 버전으로 한 번에 복사하고 활성화합니다."
            )}
          </p>
          {allBlenders.length < 2 ? (
            <div className="modal-empty">
              {tr(
                language,
                "Once two or more Blender versions are added, you can copy add-ons between them here.",
                "2개 이상의 블렌더 버전이 등록되면 여기서 버전 간 애드온을 복사할 수 있습니다."
              )}
            </div>
          ) : (
            <div className="migrate-row">
              <select
                className="select-input"
                value={sourcePath}
                onChange={(e) => setSourcePath(e.target.value)}
              >
                {allBlenders.map((b) => (
                  <option key={b.executablePath} value={b.executablePath}>
                    {tr(language, "From", "원본")}: Blender {b.version}
                  </option>
                ))}
              </select>
              <ArrowRightLeft size={16} className="migrate-arrow" />
              <select
                className="select-input"
                value={targetPath}
                onChange={(e) => setTargetPath(e.target.value)}
              >
                {allBlenders.map((b) => (
                  <option key={b.executablePath} value={b.executablePath}>
                    {tr(language, "To", "대상")}: Blender {b.version}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-primary"
                disabled={migrating || sourcePath === targetPath}
                onClick={() => void handleRunMigration()}
              >
                {migrating ? tr(language, "Copying...", "복사 중...") : tr(language, "Copy add-ons", "애드온 복사")}
              </button>
            </div>
          )}
          {migrateMsg && <div className="modal-ok">{migrateMsg}</div>}
        </section>

        {/* 7. Download cache */}
        <section className="settings-section">
          <h4>{tr(language, "Download Cache Management", "다운로드 캐시 관리")}</h4>
          <div className="cache-info-row">
            <div className="cache-info-text">
              <HardDrive size={14} strokeWidth={1.8} />
              <span>
                {tr(language, "Saved ZIPs", "저장된 ZIP")}:{" "}
                <strong>
                  {tr(language, `${cacheStats?.fileCount ?? 0}`, `${cacheStats?.fileCount ?? 0}개`)}
                </strong>{" "}
                ({cacheMb} MB)
              </span>
            </div>
            <div className="cache-actions">
              <button
                type="button"
                className="btn btn-sm btn-with-icon"
                onClick={() => void handlePickDownloadDir()}
              >
                <FolderOpen size={13} strokeWidth={1.8} />
                <span>{tr(language, "Change Folder", "폴더 변경")}</span>
              </button>
              {cacheStats?.dirPath && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void onOpenFolder(cacheStats.dirPath)}
                >
                  {tr(language, "Open Folder", "폴더 열기")}
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-danger btn-with-icon"
                disabled={!cacheStats || cacheStats.fileCount === 0}
                onClick={() => void handleClearCache()}
              >
                <Trash2 size={13} strokeWidth={1.8} />
                <span>{tr(language, "Clear Cache", "캐시 비우기")}</span>
              </button>
            </div>
          </div>
          {cacheStats?.dirPath && (
            <div className="blender-path" style={{ marginTop: 4 }}>
              {tr(language, "Path", "경로")}: {cacheStats.dirPath}
            </div>
          )}
          {cacheMsg && <div className="modal-ok">{cacheMsg}</div>}
        </section>

        {/* 8. GitHub token (optional, collapsed by default) */}
        <section className="settings-section">
          <details className="settings-collapsible">
            <summary>
              {tr(language, "GitHub Personal Access Token (Optional)", "GitHub Personal Access Token (선택)")}
              {githubToken && (
                <span className="summary-meta">{tr(language, "Saved", "등록됨")}</span>
              )}
              {!githubToken && githubTokenUnreadable && (
                <span className="summary-meta">{tr(language, "Could not read", "읽을 수 없음")}</span>
              )}
            </summary>
            <div className="settings-collapsible-body">
              <p className="modal-hint">
                {tr(
                  language,
                  "Without a token GitHub allows 60 requests per hour, so stars and update checks can stop loading when you browse a lot. A read-only token with no scopes raises this to 5,000.",
                  "토큰이 없으면 GitHub 조회가 시간당 60회로 제한되어, 많이 둘러보면 스타 수나 업데이트 확인이 잠시 안 될 수 있습니다. 권한 없는 읽기 전용 토큰을 넣으면 5,000회로 늘어납니다."
                )}
              </p>
              {githubTokenUnreadable && (
                <div className="modal-error">
                  {tr(
                    language,
                    "The saved GitHub token could not be read from the Windows credential store. GitHub requests are running without it until you save the token again.",
                    "Windows 자격 증명 저장소에서 저장된 GitHub 토큰을 읽지 못했습니다. 토큰을 다시 저장하기 전까지 GitHub 요청은 토큰 없이 진행됩니다."
                  )}
                </div>
              )}
              <div className="modal-add-row">
                <input
                  type="password"
                  className="search-input"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder={tr(language, "ghp_... or github_pat_...", "ghp_... 또는 github_pat_...")}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleSaveToken()}
                >
                  {tr(language, "Save Token", "토큰 저장")}
                </button>
                {githubToken && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      void onSaveGithubToken("")
                        .then(() => {
                          setTokenMsgError(false);
                          setTokenSavedMsg(tr(language, "GitHub token removed.", "GitHub 토큰이 삭제되었습니다."));
                        })
                        .catch((err) => {
                          setTokenMsgError(true);
                          setTokenSavedMsg(String(err instanceof Error ? err.message : err));
                        });
                    }}
                  >
                    {tr(language, "Remove Token", "토큰 삭제")}
                  </button>
                )}
              </div>
              {tokenSavedMsg && <div className={tokenMsgError ? "modal-error" : "modal-ok"}>{tokenSavedMsg}</div>}
            </div>
          </details>
        </section>

        {/* 9. Install .zip add-on */}
        <section className="settings-section">
          <h4>{tr(language, "Install .zip Add-on", ".zip 애드온 직접 설치")}</h4>
          <p className="modal-hint">
            {tr(
              language,
              "Drag and drop a .zip from Gumroad or Superhive onto the app window, or browse to it, to install it right away.",
              "Gumroad, Superhive에서 받은 .zip 파일을 앱 창에 드래그 앤 드롭하거나 찾아보기로 선택해 바로 설치할 수 있습니다."
            )}
          </p>
          <div className="modal-add-row">
            <input
              type="text"
              className="search-input"
              value={zipPathInput}
              onChange={(e) => setZipPathInput(e.target.value)}
              placeholder={tr(language, "e.g. C:\\Users\\...\\Downloads\\HardOps.zip", "예: C:\Users\...\Downloads\HardOps.zip")}
            />
            <button
              type="button"
              className="btn btn-with-icon"
              onClick={() => void handleBrowseZip()}
            >
              <FolderOpen size={14} strokeWidth={1.8} />
              <span>{tr(language, "Browse", "찾아보기")}</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={checking || !zipPathInput.trim()}
              onClick={() => void handleManualZipInstall()}
            >
              {tr(language, "Install", "설치")}
            </button>
          </div>
          {zipMsg && <div className="modal-ok">{zipMsg}</div>}
        </section>

        </div>
      </div>
    </div>
  );
}
