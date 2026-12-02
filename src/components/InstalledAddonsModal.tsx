import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpCircle,
  Clock,
  Eye,
  FolderOpen,
  Layers,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { tr } from "../lib/i18n";
import type {
  Addon,
  AddonProfile,
  BlenderInstallation,
  HistoryEntry,
  InstalledAddon,
} from "../types";

interface InstalledAddonsModalProps {
  language?: string;
  open: boolean;
  blender: BlenderInstallation | null;
  addons: InstalledAddon[];
  loading: boolean;
  updates: AddonUpdate[];
  updatingAll: boolean;
  profiles: AddonProfile[];
  recentViewedAddons: Addon[];
  activityHistory: HistoryEntry[];
  onRefresh: () => void;
  /** Updates the given catalog add-ons; all pending updates when omitted. */
  onUpdate: (targets?: Addon[]) => Promise<void>;
  onOpenFolder: (path: string) => Promise<void>;
  onToggle: (module: string, enable: boolean) => Promise<void>;
  onRemove: (module: string) => Promise<void>;
  onSaveProfile: (name: string) => Promise<void>;
  onApplyProfile: (profile: AddonProfile) => Promise<void>;
  onDeleteProfile: (name: string) => Promise<void>;
  onSelectAddonFromLibrary: (addon: Addon) => void;
  onClearHistory: () => Promise<void>;
  onClose: () => void;
}

export interface AddonUpdate {
  addon: Addon;
  installed: InstalledAddon;
}

type LibraryTab = "installed" | "updates" | "recent" | "history";

// [English, Korean] label for each activity-history action.
const ACTION_LABEL: Record<string, [string, string]> = {
  install: ["Install", "설치"],
  update: ["Update", "업데이트"],
  remove: ["Remove", "삭제"],
  migrate: ["Migrate", "마이그레이션"],
  profile: ["Profile", "프로필"],
  backup: ["Backup/Restore", "백업/복원"],
};

function actionLabel(action: string, language: string): string {
  const pair = ACTION_LABEL[action];
  return pair ? tr(language, pair[0], pair[1]) : action;
}

export function InstalledAddonsModal({
  language = "en",
  open,
  blender,
  addons,
  loading,
  updates,
  updatingAll,
  profiles,
  recentViewedAddons,
  activityHistory,
  onRefresh,
  onUpdate,
  onOpenFolder,
  onToggle,
  onRemove,
  onSaveProfile,
  onApplyProfile,
  onDeleteProfile,
  onSelectAddonFromLibrary,
  onClearHistory,
  onClose,
}: InstalledAddonsModalProps) {
  const [tab, setTab] = useState<LibraryTab>("installed");
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const updatableModules = useMemo(
    () => new Set(updates.map((u) => u.installed.module)),
    [updates]
  );
  const [search, setSearch] = useState("");
  const [userOnly, setUserOnly] = useState(true);
  const [busyModule, setBusyModule] = useState<string | null>(null);
  const [confirmDeleteMod, setConfirmDeleteMod] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [profileInput, setProfileInput] = useState("");
  const [applyingProfile, setApplyingProfile] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return addons.filter((item) => {
      if (userOnly && !item.isUserAddon) return false;
      if (q) {
        const hay = `${item.name} ${item.module} ${item.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [addons, search, userOnly]);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteMod(null);
      setActionError(null);
      return;
    }
    // Opening the library with pending updates lands on the Updates tab.
    setTab(updates.length > 0 ? "updates" : "installed");
  }, [open]);

  async function runUpdate(targets?: Addon[], rowId?: string) {
    setUpdatingId(rowId ?? null);
    setActionError(null);
    try {
      await onUpdate(targets);
    } catch (err) {
      setActionError(tr(language, `Update failed: ${String(err)}`, `업데이트 실패: ${String(err)}`));
    } finally {
      setUpdatingId(null);
    }
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSaveProfileSubmit() {
    const name = profileInput.trim();
    if (!name) return;
    await onSaveProfile(name);
    setProfileInput("");
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card modal-wide"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>
            {tr(language, "Library", "라이브러리")} {blender ? `(Blender ${blender.version})` : ""}
          </h3>
          <button type="button" className="btn-icon" onClick={onClose}>
            ✕
          </button>
        </div>

{actionError && <div className="modal-error" style={{ marginBottom: 8 }}>{actionError}</div>}
        <div className="lib-tabs">
          <button
            type="button"
            className={`lib-tab-btn ${tab === "installed" ? "active" : ""}`}
            onClick={() => setTab("installed")}
          >
            <Layers size={14} strokeWidth={1.9} />
            <span>{tr(language, "Installed", "설치된 애드온")} ({addons.filter((a) => a.isUserAddon).length})</span>
          </button>
          <button
            type="button"
            className={`lib-tab-btn ${tab === "updates" ? "active" : ""}`}
            onClick={() => setTab("updates")}
          >
            <ArrowUpCircle size={14} strokeWidth={1.9} />
            <span>{tr(language, "Updates", "업데이트")} ({updates.length})</span>
          </button>
          <button
            type="button"
            className={`lib-tab-btn ${tab === "recent" ? "active" : ""}`}
            onClick={() => setTab("recent")}
          >
            <Eye size={14} strokeWidth={1.9} />
            <span>{tr(language, "Recently Viewed", "최근 본 애드온")} ({recentViewedAddons.length})</span>
          </button>
          <button
            type="button"
            className={`lib-tab-btn ${tab === "history" ? "active" : ""}`}
            onClick={() => setTab("history")}
          >
            <Clock size={14} strokeWidth={1.9} />
            <span>{tr(language, "Activity History", "활동 기록")} ({activityHistory.length})</span>
          </button>
        </div>

        {tab === "installed" && (
          !blender ? (
            <div className="modal-empty">
              {tr(language, "No Blender detected. Please configure a Blender path in Settings first.", "감지된 블렌더가 없습니다. 먼저 환경 설정에서 블렌더 경로를 등록해 주세요.")}
            </div>
          ) : (
            <>
              {/* Workspace Profile Switcher */}
              <div className="profile-bar">
                <div className="profile-bar-top">
                  <span className="profile-bar-label">{tr(language, "Workspace Profiles", "작업 프로필(모드) 전환")}</span>
                  <div className="profile-add-inline">
                    <input
                      type="text"
                      className="col-input"
                      value={profileInput}
                      onChange={(e) => setProfileInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleSaveProfileSubmit();
                        }
                      }}
                      placeholder={tr(language, "Profile name (e.g., Modeling, Lightweight)", "프로필 이름 (예: 모델링 모드, 가벼운 모드)")}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!profileInput.trim()}
                      onClick={() => void handleSaveProfileSubmit()}
                    >
                      {tr(language, "Save Current", "현재 상태 저장")}
                    </button>
                  </div>
                </div>
                {profiles.length > 0 && (
                  <div className="profile-pills">
                    {profiles.map((p) => (
                      <span key={p.name} className="profile-pill">
                        <button
                          type="button"
                          className="profile-pill-apply"
                          disabled={applyingProfile !== null}
                          onClick={async () => {
                            setApplyingProfile(p.name);
                            setActionError(null);
                            try {
                              await onApplyProfile(p);
                            } catch (err) {
                              setActionError(tr(language, `Failed to apply profile: ${String(err)}`, `프로필 적용 실패: ${String(err)}`));
                            } finally {
                              setApplyingProfile(null);
                            }
                          }}
                          title={tr(language, `${p.enabledModules.length} add-ons to enable`, `활성화 대상 ${p.enabledModules.length}개`)}
                        >
                          {applyingProfile === p.name
                            ? tr(language, "Applying...", "적용 중...")
                            : `${p.name} (${p.enabledModules.length})`}
                        </button>
                        <button
                          type="button"
                          className="col-filter-del"
                          title={tr(language, "Delete profile", "프로필 삭제")}
                          onClick={() => void onDeleteProfile(p.name)}
                        >
                          <X size={11} strokeWidth={2.2} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="modal-toolbar">
                <input
                  type="search"
                  className="search-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tr(language, "Search installed add-on name or module...", "설치된 애드온 이름 또는 모듈명 검색...")}
                />
                <label className="inline-toggle">
                  <input
                    type="checkbox"
                    checked={userOnly}
                    onChange={(e) => setUserOnly(e.target.checked)}
                  />
                  <span>{tr(language, "User add-ons only", "사용자 설치만")}</span>
                </label>
                <button
                  type="button"
                  className="btn btn-sm btn-with-icon"
                  disabled={loading}
                  onClick={onRefresh}
                >
                  <RefreshCw size={13} strokeWidth={1.8} />
                  <span>{loading ? tr(language, "Loading...", "조회 중...") : tr(language, "Refresh", "새로고침")}</span>
                </button>
              </div>

              <div className="modal-list modal-list-tall">
                {loading && addons.length === 0 ? (
                  <div className="modal-empty">
                    {tr(language, "Loading installed add-ons from Blender...", "블렌더에서 설치된 애드온 목록을 불러오는 중...")}
                  </div>
                ) : visible.length === 0 ? (
                  <div className="modal-empty">{tr(language, "No installed add-ons to display.", "표시할 설치된 애드온이 없습니다.")}</div>
                ) : (
                  visible.map((item) => {
                    const busy = busyModule === item.module;
                    return (
                      <div key={item.module} className="blender-row">
                        <div className="installed-info">
                          <div className="installed-title-row">
                            <strong>{item.name}</strong>
                            {item.version && (
                              <span className="version-chip">v{item.version}</span>
                            )}
                            <span
                              className={`badge ${item.enabled ? "badge-free" : "badge-external"}`}
                            >
                              {item.enabled ? tr(language, "Enabled", "활성") : tr(language, "Disabled", "비활성")}
                            </span>
                            {updatableModules.has(item.module) && (
                              <button
                                type="button"
                                className="badge badge-update badge-button"
                                onClick={() => setTab("updates")}
                              >
                                {tr(language, "Update Available", "업데이트 가능")}
                              </button>
                            )}
                          </div>
                          <div className="blender-path">
                            {tr(language, "Module", "모듈")}: {item.module}
                            {item.category ? `, ${item.category}` : ""}
                          </div>
                        </div>
                        <div className="installed-actions">
                          {item.installPath && (
                            <button
                              type="button"
                              className="btn btn-sm btn-with-icon"
                              title={item.installPath}
                              onClick={() => void onOpenFolder(item.installPath!)}
                            >
                              <FolderOpen size={13} strokeWidth={1.8} />
                              <span>{tr(language, "Folder", "폴더")}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={async () => {
                              setBusyModule(item.module);
                              setActionError(null);
                              try {
                                await onToggle(item.module, !item.enabled);
                              } catch (err) {
                                setActionError(tr(language, `Failed to change state: ${String(err)}`, `상태 변경 실패: ${String(err)}`));
                              } finally {
                                setBusyModule(null);
                              }
                            }}
                          >
                            {item.enabled ? tr(language, "Disable", "비활성화") : tr(language, "Enable", "활성화")}
                          </button>
                          {item.isUserAddon && (
                            confirmDeleteMod === item.module ? (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-danger"
                                  disabled={busy}
                                  onClick={async () => {
                                    setBusyModule(item.module);
                                    setActionError(null);
                                    try {
                                      await onRemove(item.module);
                                      setConfirmDeleteMod(null);
                                    } catch (err) {
                                      setActionError(tr(language, `Remove failed: ${String(err)}`, `삭제 실패: ${String(err)}`));
                                    } finally {
                                      setBusyModule(null);
                                    }
                                  }}
                                >
                                  {tr(language, "Confirm Remove", "정말 삭제")}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  disabled={busy}
                                  onClick={() => setConfirmDeleteMod(null)}
                                >
                                  {tr(language, "Cancel", "취소")}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-sm btn-danger btn-with-icon"
                                disabled={busy}
                                onClick={() => setConfirmDeleteMod(item.module)}
                              >
                                <Trash2 size={13} strokeWidth={1.8} />
                                <span>{tr(language, "Remove", "삭제")}</span>
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )
        )}

        {tab === "updates" && (
          <>
            <div className="modal-toolbar">
              <span className="modal-hint" style={{ margin: 0, flex: 1 }}>
                {updates.length > 0
                  ? tr(
                      language,
                      `${updates.length} installed add-on(s) have a newer version.`,
                      `설치된 애드온 중 ${updates.length}개의 새 버전이 있습니다.`
                    )
                  : tr(language, "All add-ons are up to date.", "모든 애드온이 최신 버전입니다.")}
              </span>
              {updates.length > 0 && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm btn-with-icon"
                  disabled={updatingAll}
                  onClick={() => void runUpdate()}
                >
                  <ArrowUpCircle size={13} strokeWidth={2} />
                  <span>
                    {updatingAll && updatingId === null
                      ? tr(language, "Updating...", "업데이트 중...")
                      : tr(language, `Update All (${updates.length})`, `모두 업데이트 (${updates.length})`)}
                  </span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-with-icon"
                disabled={loading || updatingAll}
                onClick={onRefresh}
              >
                <RefreshCw size={13} strokeWidth={1.8} />
                <span>{loading ? tr(language, "Loading...", "조회 중...") : tr(language, "Refresh", "새로고침")}</span>
              </button>
            </div>
            <div className="modal-list modal-list-tall">
              {updates.length === 0 ? (
                <div className="modal-empty">
                  {tr(
                    language,
                    "No updates found. Versions are compared with each add-on's latest GitHub release.",
                    "업데이트할 애드온이 없습니다. 각 애드온의 최신 GitHub 릴리즈와 버전을 비교합니다."
                  )}
                </div>
              ) : (
                updates.map(({ addon, installed }) => (
                  <div key={addon.id} className="blender-row">
                    <div className="installed-info">
                      <div className="installed-title-row">
                        <strong>{installed.name || addon.name}</strong>
                        <span className="version-chip">
                          v{installed.version} → v{(addon.downloadInfo?.releaseTag ?? "").replace(/^v/i, "")}
                        </span>
                      </div>
                      <div className="blender-path">
                        {addon.descriptionKo || addon.description}
                      </div>
                    </div>
                    <div className="installed-actions">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          onSelectAddonFromLibrary(addon);
                          onClose();
                        }}
                      >
                        {tr(language, "Details", "상세 보기")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary btn-with-icon"
                        disabled={updatingAll}
                        onClick={() => void runUpdate([addon], addon.id)}
                      >
                        <ArrowUpCircle size={13} strokeWidth={2} />
                        <span>
                          {updatingId === addon.id
                            ? tr(language, "Updating...", "업데이트 중...")
                            : tr(language, "Update", "업데이트")}
                        </span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {tab === "recent" && (
          <div className="modal-list modal-list-tall">
            {recentViewedAddons.length === 0 ? (
              <div className="modal-empty">
                {tr(language, "No recently viewed add-ons yet. Click any card to record it here.", "최근 열어본 애드온이 아직 없습니다. 카드를 클릭하면 여기에 자동으로 기록됩니다.")}
              </div>
            ) : (
              recentViewedAddons.map((addon) => (
                <div key={addon.id} className="blender-row">
                  <div className="installed-info">
                    <div className="installed-title-row">
                      <strong>{addon.name}</strong>
                      <span className={`badge ${addon.isPaid ? "badge-paid" : "badge-free"}`}>
                        {addon.isPaid ? tr(language, "Paid", "유료") : tr(language, "Free", "무료")}
                      </span>
                      <span className="badge badge-external">{addon.platform}</span>
                    </div>
                    <div className="blender-path">
                      {addon.descriptionKo || addon.description}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      onSelectAddonFromLibrary(addon);
                      onClose();
                    }}
                  >
                    {tr(language, "Details", "상세 보기")}
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "history" && (
          <>
            <div className="modal-toolbar">
              <span className="modal-hint" style={{ margin: 0, flex: 1 }}>
                {tr(language, "Up to 50 recent install, update, remove, profile, and backup actions are stored.", "설치, 업데이트, 삭제, 프로필 전환, 백업 내역이 최근 50건까지 저장됩니다.")}
              </span>
              {activityHistory.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void onClearHistory()}
                >
                  {tr(language, "Clear History", "기록 비우기")}
                </button>
              )}
            </div>
            <div className="modal-list modal-list-tall">
              {activityHistory.length === 0 ? (
                <div className="modal-empty">{tr(language, "No activity history yet.", "아직 활동 기록이 없습니다.")}</div>
              ) : (
                activityHistory.map((h, idx) => (
                  <div key={`${h.timestamp}-${idx}`} className="blender-row">
                    <div className="installed-info">
                      <div className="installed-title-row">
                        <span className="badge badge-github">
                          {actionLabel(h.action, language)}
                        </span>
                        <strong>{h.addonName}</strong>
                        <span className="history-time">{h.timestamp}</span>
                      </div>
                      <div className="blender-path">{h.detail}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {tr(language, "Close", "닫기")}
          </button>
        </div>
      </div>
    </div>
  );
}
