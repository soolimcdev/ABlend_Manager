import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileText,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Package,
  Play,
  ShieldCheck,
  Star,
  StickyNote,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { compareVersions } from "../lib/catalogFilter";
import { formatCategoryLabel } from "../lib/categoryLabels";
import { tr } from "../lib/i18n";
import { AddonEmblem } from "./AddonEmblem";
import type {
  Addon,
  BlenderInstallation,
  DownloadProgressEvent,
  ReleaseNotes,
} from "../types";

interface DetailPanelProps {
  addon: Addon | null;
  isFavorite: boolean;
  isInstalled: boolean;
  hasUpdate?: boolean;
  language?: string;
  preferKorean?: boolean;
  translatedDesc?: string | null;
  installedVersion?: string | null;
  installedPath?: string | null;
  installedModule?: string | null;
  installedEnabled?: boolean;
  onToggleInstalled?: (module: string, enable: boolean) => Promise<void>;
  onRemoveInstalled?: (module: string) => Promise<void>;
  previewImages?: string[];
  loadingPreviews?: boolean;
  releaseNotes?: ReleaseNotes | null;
  loadingReleaseNotes?: boolean;
  onFetchReleaseNotes?: (addon: Addon) => void;
  onRemoveCustomAddon?: (addonId: string) => void;
  allCollectionNames: string[];
  addonCollections: string[];
  addonNote: string;
  onAddToCollection: (addonId: string, collectionName: string) => void;
  onRemoveFromCollection: (addonId: string, collectionName: string) => void;
  onSaveNote: (addonId: string, note: string) => void;
  onOpenInstalledFolder?: (path: string) => void;
  blenders: BlenderInstallation[];
  selectedBlenderPath: string;
  onSelectBlenderPath: (path: string) => void;
  onToggleFavorite: (addonId: string) => void;
  busyMessage: string | null;
  progress: DownloadProgressEvent | null;
  statusMessage: string;
  onResolveRelease: (addon: Addon) => void;
  onCheckCompatibility: (addon: Addon) => void;
  onDownloadOrInstall: (addon: Addon, autoInstall: boolean) => void;
  onOpenExternal: (url: string) => void;
  onLaunchBlender?: () => void;
  onClose?: () => void;
}

export function DetailPanel({
  addon,
  isFavorite,
  isInstalled,
  hasUpdate,
  language = "en",
  preferKorean = false,
  translatedDesc,
  installedVersion,
  installedPath,
  installedModule,
  installedEnabled = false,
  onToggleInstalled,
  onRemoveInstalled,
  previewImages = [],
  loadingPreviews = false,
  releaseNotes = null,
  loadingReleaseNotes = false,
  onFetchReleaseNotes,
  onRemoveCustomAddon,
  allCollectionNames,
  addonCollections,
  addonNote,
  onAddToCollection,
  onRemoveFromCollection,
  onSaveNote,
  onOpenInstalledFolder,
  blenders,
  selectedBlenderPath,
  onSelectBlenderPath,
  onToggleFavorite,
  busyMessage,
  progress,
  statusMessage,
  onResolveRelease,
  onCheckCompatibility,
  onDownloadOrInstall,
  onOpenExternal,
  onLaunchBlender,
  onClose,
}: DetailPanelProps) {
  const [noteDraft, setNoteDraft] = useState(addonNote);
  const [noteSaved, setNoteSaved] = useState(false);
  const [newColInput, setNewColInput] = useState("");
  const [brokenUrls, setBrokenUrls] = useState<Set<string>>(new Set());
  const [activePreviewIdx, setActivePreviewIdx] = useState(0);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [modActionBusy, setModActionBusy] = useState(false);
  const [confirmRemoveInstalled, setConfirmRemoveInstalled] = useState(false);

  useEffect(() => {
    setNoteDraft(addonNote);
    setNoteSaved(false);
  }, [addon?.id, addonNote]);

  useEffect(() => {
    setBrokenUrls(new Set());
    setActivePreviewIdx(0);
    setLightboxUrl(null);
    setNewColInput("");
    setConfirmRemoveInstalled(false);
    setModActionBusy(false);
  }, [addon?.id]);

  useEffect(() => {
    if (!lightboxUrl) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        setLightboxUrl(null);
      }
    };
    window.addEventListener("keydown", onEsc, true);
    return () => window.removeEventListener("keydown", onEsc, true);
  }, [lightboxUrl]);

  if (!addon) {
    return (
      <aside className="detail-panel detail-empty">
        <Package size={32} strokeWidth={1.5} className="empty-icon" />
        <h2>{tr(language, "Select an Add-on", "애드온을 선택하세요")}</h2>
        <p>
          {tr(language, "Click a card to view descriptions, preview images, compatibility, personal notes, collections, and 1-click install.", "카드를 클릭하면 한국어 설명, 미리보기 이미지, 호환성, 개인 메모, 컬렉션과 원클릭 설치 버튼이 표시됩니다.")}
        </p>
        <p className="drop-tip">
          {tr(language, "Drag and drop a .zip file from Gumroad or Superhive into this window to install it directly into your selected Blender version.", "Gumroad나 Superhive에서 받은 .zip 파일을 창에 끌어다 놓으면 선택한 블렌더 버전에 바로 설치됩니다.")}
        </p>
      </aside>
    );
  }

  const validPreviews = previewImages.filter((u) => !brokenUrls.has(u));
  const currentPreview =
    validPreviews[Math.min(activePreviewIdx, Math.max(0, validPreviews.length - 1))] ?? null;

  const isBusy = busyMessage !== null;
  const pct =
    progress && progress.addonId === addon.id && progress.total
      ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100))
      : null;

  const extraEntries = Object.entries(addon.extraLinks ?? {});
  const primaryDescription =
    translatedDesc ||
    (preferKorean ? addon.descriptionKo : null) ||
    addon.description ||
    "No description available.";

  const canDirectInstall = Boolean(addon.isGithub || addon.downloadInfo?.canDirectDownload);
  const isCustomAddon = addon.id.startsWith("custom-");

  const activeBlender = blenders.find(
    (b) => b.executablePath === selectedBlenderPath
  );

  let compatStatusClass = "compat-neutral";
  let compatState: "ok" | "warn" | "neutral" = "neutral";
  let compatBadgeText = "";
  if (addon.compatibility) {
    const minVer = addon.compatibility.minBlenderVersion;
    if (minVer && activeBlender) {
      if (compareVersions(activeBlender.version, minVer) >= 0) {
        compatStatusClass = "compat-ok";
        compatState = "ok";
        compatBadgeText = tr(language, `Compatible with Blender ${activeBlender.version}`, `내 Blender ${activeBlender.version} 호환`);
      } else {
        compatStatusClass = "compat-warn";
        compatState = "warn";
        compatBadgeText = tr(language, `Requires Blender ${minVer} (current ${activeBlender.version})`, `최소 Blender ${minVer} 필요 (현재 ${activeBlender.version})`);
      }
    } else if (addon.compatibility.isExtension42) {
      compatStatusClass = "compat-ok";
      compatState = "ok";
      compatBadgeText = tr(language, "Blender 4.2+ Extension Format", "Blender 4.2+ Extension 규격");
    }
  }

  const unassignedCollections = allCollectionNames.filter(
    (c) => !addonCollections.includes(c)
  );

  function commitNote() {
    if (!addon) return;
    if (noteDraft !== addonNote) {
      onSaveNote(addon.id, noteDraft);
      setNoteSaved(true);
      setTimeout(() => setNoteSaved(false), 1800);
    }
  }

  function handleAddCollectionSubmit() {
    if (!addon) return;
    const trimmed = newColInput.trim();
    if (!trimmed) return;
    onAddToCollection(addon.id, trimmed);
    setNewColInput("");
  }

  return (
    <aside className="detail-panel">
      <div className="detail-header">
        <div className="detail-top-row">
          <AddonEmblem addon={addon} size="md" />
          <div className="detail-top-meta">
            <div className="detail-title-row">
              <h2>{addon.name}</h2>
              <div className="detail-head-btns">
                <button
                  type="button"
                  className={`fav-btn fav-btn-lg ${isFavorite ? "active" : ""}`}
                  title={isFavorite ? tr(language, "Remove from Favorites", "즐겨찾기 해제") : tr(language, "Add to Favorites", "즐겨찾기 추가")}
                  onClick={() => onToggleFavorite(addon.id)}
                >
                  <Star
                    size={17}
                    strokeWidth={1.8}
                    fill={isFavorite ? "currentColor" : "none"}
                  />
                </button>
                {onClose && (
                  <button
                    type="button"
                    className="detail-close-btn"
                    title={tr(language, "Close details", "상세 닫기")}
                    onClick={onClose}
                  >
                    <X size={16} strokeWidth={2} />
                  </button>
                )}
              </div>
            </div>
            <div className="detail-crumb">
              {formatCategoryLabel(addon.category, language)} &rsaquo; {addon.subcategory}
            </div>
          </div>
        </div>

        <div className="badge-row">
          {hasUpdate ? (
            <span className="badge badge-update">
              {tr(language, "Update Available", "업데이트 가능")}{installedVersion ? ` (v${installedVersion})` : ""}
            </span>
          ) : (
            isInstalled && (
              <span className="badge badge-installed">
                {tr(language, "Installed", "설치됨")}{installedVersion ? ` v${installedVersion}` : ""}
              </span>
            )
          )}
          {addon.isRecent && <span className="badge badge-new">NEW</span>}
          {isCustomAddon && <span className="badge badge-collection">{tr(language, "Custom", "직접 등록")}</span>}
          <span className={`badge ${addon.isPaid ? "badge-paid" : "badge-free"}`}>
            {addon.isPaid ? tr(language, "Paid", "유료") : tr(language, "Free", "무료")}
          </span>
          <span
            className={`badge ${addon.isGithub ? "badge-github" : "badge-external"}`}
          >
            {addon.isGithub
              ? tr(language, "GitHub 1-Click Install", "GitHub 직접 설치")
              : canDirectInstall
                ? tr(language, "Official Extension Install", "공식 확장 직접 설치")
                : addon.platform}
          </span>
        </div>
      </div>

      {/* Preview Gallery */}
      {(loadingPreviews || currentPreview) && (
        <div className="preview-box">
          {loadingPreviews && !currentPreview ? (
            <div className="preview-skeleton">
              <ImageIcon size={16} strokeWidth={1.6} />
              <span>{tr(language, "Loading preview images...", "미리보기 이미지 불러오는 중...")}</span>
            </div>
          ) : (
            currentPreview && (
              <>
                <div
                  className="preview-main-wrap"
                  onClick={() => setLightboxUrl(currentPreview)}
                  title={tr(language, "Click to zoom", "클릭하여 크게 보기")}
                >
                  <img
                    src={currentPreview}
                    alt={tr(language, `${addon.name} preview`, `${addon.name} 미리보기`)}
                    className="preview-main-img"
                    loading="lazy"
                    onError={() =>
                      setBrokenUrls((prev) => new Set([...prev, currentPreview]))
                    }
                  />
                </div>
                {validPreviews.length > 1 && (
                  <div className="preview-thumbs">
                    {validPreviews.map((url, idx) => (
                      <button
                        key={url}
                        type="button"
                        className={`preview-thumb-btn ${idx === activePreviewIdx ? "active" : ""}`}
                        onClick={() => setActivePreviewIdx(idx)}
                      >
                        <img
                          src={url}
                          alt={tr(language, `Thumbnail ${idx + 1}`, `썸네일 ${idx + 1}`)}
                          loading="lazy"
                          onError={() =>
                            setBrokenUrls((prev) => new Set([...prev, url]))
                          }
                        />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )
          )}
        </div>
      )}

      <div className="detail-desc-box">
        <p>{primaryDescription}</p>
        {(translatedDesc || (preferKorean && addon.descriptionKo)) && addon.description && (
          <details className="detail-en-toggle">
            <summary>{tr(language, "View Original English", "영문 원문 보기")}</summary>
            <p className="detail-en-text">{addon.description}</p>
          </details>
        )}
        {extraEntries.length > 0 && (
          <div className="detail-extra-links">
            <span>{tr(language, "Extra Links:", "추가 링크:")}</span>
            {extraEntries.map(([label, href]) => (
              <button
                key={label}
                type="button"
                className="link-chip"
                onClick={() => onOpenExternal(href)}
              >
                {label}
                <ArrowUpRight size={11} />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Collections & Personal Notes */}
      <div className="personal-org-box">
        <div className="personal-org-section">
          <div className="personal-org-label">
            <FolderPlus size={13} strokeWidth={1.9} />
            <span>{tr(language, "Collections", "작업 컬렉션")}</span>
          </div>
          <div className="collection-tags-row">
            {addonCollections.map((col) => (
              <span key={col} className="col-tag">
                {col}
                <button
                  type="button"
                  className="col-tag-remove"
                  title={tr(language, "Remove from collection", "컬렉션에서 제거")}
                  onClick={() => onRemoveFromCollection(addon.id, col)}
                >
                  <X size={10} strokeWidth={2.4} />
                </button>
              </span>
            ))}
            {unassignedCollections.slice(0, 4).map((col) => (
              <button
                key={col}
                type="button"
                className="col-tag-suggest"
                onClick={() => onAddToCollection(addon.id, col)}
              >
                + {col}
              </button>
            ))}
          </div>
          <div className="col-add-inline">
            <input
              type="text"
              className="col-input"
              value={newColInput}
              onChange={(e) => setNewColInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddCollectionSubmit();
                }
              }}
              placeholder={tr(language, "New collection name (e.g., Rigging, ArchViz)", "새 컬렉션 이름 (예: 리깅용, 건축용)")}
            />
            <button
              type="button"
              className="btn btn-sm"
              disabled={!newColInput.trim()}
              onClick={handleAddCollectionSubmit}
            >
              {tr(language, "Add", "추가")}
            </button>
          </div>
        </div>

        <div className="personal-org-section">
          <div className="personal-org-label">
            <StickyNote size={13} strokeWidth={1.9} />
            <span>{tr(language, "Personal Notes", "개인 메모")}</span>
            {noteSaved && <span className="note-saved-badge">{tr(language, "Saved", "저장됨")}</span>}
          </div>
          <textarea
            className="note-textarea"
            rows={2}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onBlur={commitNote}
            placeholder={tr(language, "Write shortcuts or workflow tips (auto-saves on blur)", "단축키나 작업 팁을 적어두세요 (포커스 벗어나면 자동 저장)")}
          />
        </div>
      </div>

      <div className="detail-url" title={addon.url}>
        {addon.url}
      </div>

      {addon.compatibility && (
        <div className={`compat-box ${compatStatusClass}`}>
          {compatBadgeText && (
            <strong className="compat-title-line">
              {compatState === "ok" && <CheckCircle2 size={14} strokeWidth={2} />}
              {compatState === "warn" && <AlertTriangle size={14} strokeWidth={2} />}
              <span>{compatBadgeText}</span>
            </strong>
          )}
          <div>{addon.compatibility.summary}</div>
        </div>
      )}

      {canDirectInstall && addon.downloadInfo && (
        <div className="release-box">
          <div>
            <strong>
              {addon.downloadInfo.releaseTag
                ? tr(language, `Latest release: ${addon.downloadInfo.releaseTag}`, `최신 릴리즈: ${addon.downloadInfo.releaseTag}`)
                : tr(language, `Default branch: ${addon.downloadInfo.defaultBranch ?? "main"}`, `기본 브랜치: ${addon.downloadInfo.defaultBranch ?? "main"}`)}
            </strong>
          </div>
          <div className="release-file">
            {tr(language, "File", "파일")}: {addon.downloadInfo.assetName ?? "ZIP"}
          </div>
          <div className="release-note">{addon.downloadInfo.note}</div>
        </div>
      )}

      {addon.isGithub && (
        <div className="detail-tool-row">
          <button
            type="button"
            className="btn btn-sm btn-with-icon"
            disabled={isBusy}
            onClick={() => onResolveRelease(addon)}
          >
            <Tag size={13} strokeWidth={1.8} />
            <span>{tr(language, "Latest Release", "최신 릴리즈")}</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-with-icon"
            disabled={isBusy}
            onClick={() => onCheckCompatibility(addon)}
          >
            <ShieldCheck size={13} strokeWidth={1.8} />
            <span>{tr(language, "Compatibility", "호환성")}</span>
          </button>
          {onFetchReleaseNotes && (
            <button
              type="button"
              className={`btn btn-sm btn-with-icon ${hasUpdate ? "btn-primary" : ""}`}
              disabled={isBusy || loadingReleaseNotes}
              onClick={() => onFetchReleaseNotes(addon)}
            >
              <FileText size={13} strokeWidth={1.8} />
              <span>{loadingReleaseNotes ? tr(language, "Loading...", "조회 중...") : tr(language, "Release Notes", "릴리즈 노트")}</span>
            </button>
          )}
        </div>
      )}

      {releaseNotes && (
        <div className="release-notes-box">
          <div className="release-notes-head">
            <strong>
              {releaseNotes.title} ({releaseNotes.tag})
            </strong>
            {releaseNotes.publishedAt && (
              <span className="release-notes-date">{releaseNotes.publishedAt}</span>
            )}
          </div>
          <pre className="release-notes-body">{releaseNotes.body}</pre>
          <button
            type="button"
            className="link-chip"
            onClick={() => onOpenExternal(releaseNotes.htmlUrl)}
          >
            {tr(language, "View full changelog on GitHub", "GitHub에서 전체 변경 내역 보기")}
            <ArrowUpRight size={11} />
          </button>
        </div>
      )}

      <div className="detail-field">
        <label htmlFor="blender-select">{tr(language, "Target Blender Version", "설치 대상 블렌더 버전")}</label>
        <select
          id="blender-select"
          className="select-input"
          value={selectedBlenderPath}
          onChange={(e) => onSelectBlenderPath(e.target.value)}
        >
          {blenders.length === 0 ? (
            <option value="">{tr(language, "No Blender detected (configure in Settings)", "감지된 블렌더 없음 (설정 필요)")}</option>
          ) : (
            blenders.map((b) => (
              <option key={b.executablePath} value={b.executablePath}>
                Blender {b.version} ({b.source})
              </option>
            ))
          )}
        </select>
      </div>

      {pct !== null && (
        <div className="progress-wrap">
          <div className="progress-bar" style={{ width: `${pct}%` }} />
          <span className="progress-text">{pct}%</span>
        </div>
      )}

      {(busyMessage || statusMessage) && (
        <div className="detail-status">{busyMessage ?? statusMessage}</div>
      )}

      <div className="detail-quick-row">
        {activeBlender && onLaunchBlender && (
          <button
            type="button"
            className="btn btn-sm btn-with-icon btn-center"
            onClick={onLaunchBlender}
          >
            <Play size={13} strokeWidth={2} />
            <span>{tr(language, `Launch Blender ${activeBlender.version}`, `Blender ${activeBlender.version} 실행`)}</span>
          </button>
        )}
        {installedPath && onOpenInstalledFolder && (
          <button
            type="button"
            className="btn btn-sm btn-with-icon btn-center"
            title={installedPath}
            onClick={() => onOpenInstalledFolder(installedPath)}
          >
            <FolderOpen size={13} strokeWidth={1.8} />
            <span>{tr(language, "Open Add-on Folder", "설치 폴더 열기")}</span>
          </button>
        )}
      </div>


      {isInstalled && installedModule && (onToggleInstalled || onRemoveInstalled) && (
        <div className="detail-installed-bar">
          {onToggleInstalled && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={modActionBusy}
              onClick={async () => {
                setModActionBusy(true);
                try {
                  await onToggleInstalled(installedModule, !installedEnabled);
                } finally {
                  setModActionBusy(false);
                }
              }}
            >
              {installedEnabled
                ? tr(language, "Disable Add-on", "비활성화")
                : tr(language, "Enable Add-on", "활성화")}
            </button>
          )}
          {onRemoveInstalled && (
            confirmRemoveInstalled ? (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={modActionBusy}
                  onClick={async () => {
                    setModActionBusy(true);
                    try {
                      await onRemoveInstalled(installedModule);
                      setConfirmRemoveInstalled(false);
                    } finally {
                      setModActionBusy(false);
                    }
                  }}
                >
                  {tr(language, "Confirm Remove", "정말 삭제")}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={modActionBusy}
                  onClick={() => setConfirmRemoveInstalled(false)}
                >
                  {tr(language, "Cancel", "취소")}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-danger btn-with-icon"
                disabled={modActionBusy}
                onClick={() => setConfirmRemoveInstalled(true)}
              >
                <Trash2 size={13} strokeWidth={1.8} />
                <span>{tr(language, "Uninstall", "제거")}</span>
              </button>
            )
          )}
        </div>
      )}

      <div className="detail-actions">
        {canDirectInstall ? (
          <>
            <button
              type="button"
              className="btn btn-primary btn-full btn-with-icon btn-center"
              disabled={isBusy}
              onClick={() => onDownloadOrInstall(addon, true)}
            >
              <Download size={15} strokeWidth={2} />
              <span>
                {isInstalled
                  ? tr(language, "Update to Latest Version", "최신 버전으로 업데이트")
                  : tr(language, "Download & 1-Click Install", "다운로드 및 원클릭 설치")}
              </span>
            </button>
            <button
              type="button"
              className="btn btn-full"
              disabled={isBusy}
              onClick={() => onDownloadOrInstall(addon, false)}
            >
              {tr(language, "Download ZIP Only", "ZIP 파일만 다운로드")}
            </button>
            <button
              type="button"
              className="btn btn-external btn-full btn-with-icon btn-center"
              onClick={() => onOpenExternal(addon.url)}
            >
              <span>
                {addon.isGithub
                  ? tr(language, "Open GitHub Repository", "GitHub 저장소 열기")
                  : tr(language, `Open ${addon.platform} Page`, `${addon.platform} 페이지 열기`)}
              </span>
              <ArrowUpRight size={14} strokeWidth={2} />
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-external btn-full btn-with-icon btn-center"
            onClick={() => onOpenExternal(addon.url)}
          >
            <span>{tr(language, `Get on Official Page (${addon.platform})`, `공식 페이지에서 받기 (${addon.platform})`)}</span>
            <ArrowUpRight size={14} strokeWidth={2} />
          </button>
        )}
        {isCustomAddon && onRemoveCustomAddon && (
          <button
            type="button"
            className="btn btn-danger btn-full btn-with-icon btn-center"
            onClick={() => onRemoveCustomAddon(addon.id)}
          >
            <Trash2 size={14} strokeWidth={1.8} />
            <span>{tr(language, "Remove Custom Add-on", "직접 등록한 애드온 제거")}</span>
          </button>
        )}
      </div>

      {lightboxUrl && (
        <div className="lightbox-backdrop" onClick={() => setLightboxUrl(null)}>
          <img
            src={lightboxUrl}
            alt={tr(language, "Enlarged preview", "미리보기 확대")}
            className="lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            type="button"
            className="lightbox-close"
            onClick={() => setLightboxUrl(null)}
          >
            <X size={20} />
          </button>
        </div>
      )}
    </aside>
  );
}
