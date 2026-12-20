import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, LayoutGrid, List, X } from "lucide-react";
import { AddonCard } from "./components/AddonCard";
import { CategoryIcon } from "./components/Icons";
import { BlenderSettingsModal } from "./components/BlenderSettingsModal";
import { DetailPanel } from "./components/DetailPanel";
import { InstalledAddonsModal, type AddonUpdate } from "./components/InstalledAddonsModal";
import { NavRail } from "./components/NavRail";
import { OnboardingModal } from "./components/OnboardingModal";
import { StoreShowcasePanels } from "./components/StoreShowcasePanels";
import { TaskQueueBar } from "./components/TaskQueueBar";
import { TopBar, type RailTab } from "./components/TopBar";
import {
  ALL_CATEGORIES_KEY,
  computeCategoryCounts,
  filterAndSortAddons,
  compareVersions,
  findInstalledAddon,
  hasAvailableUpdate,
} from "./lib/catalogFilter";
import { detectSystemLanguage, getUiStrings, setCurrentLanguage, tr } from "./lib/i18n";
import {
  formatCategoryLabel,
} from "./lib/categoryLabels";
import {
  applyAddonProfile,
  backupBlenderProfile,
  checkAddonCompatibility,
  checkAppUpdate,
  clearDownloadCache,
  deleteLanguagePack,
  detectBlenders,
  downloadLanguagePack,
  downloadAndInstallAddon,
  fetchAddonPreviews,
  fetchCategoryPopularity,
  fetchCustomGithubAddon,
  fetchReleaseNotes,
  getSettings,
  inspectBlenderPath,
  installLocalZip,
  isBlenderRunning,
  launchBlender,
  listInstalledAddons,
  listLanguagePacks,
  listenDownloadProgress,
  listenFileDrop,
  listenLangPackEntries,
  listenLangPackProgress,
  listenAddonsTranslated,
  listenSyncStatus,
  loadInitialCatalog,
  loadLanguagePack,
  migrateAddonsBetweenBlenders,
  openAddonFolder,
  openExternalUrl,
  refreshCatalog,
  refreshReleaseInfo,
  removeInstalledAddon,
  resolveAddonDownload,
  restoreBlenderProfile,
  toggleInstalledAddon,
  translateMissingAddons,
  translateSingleAddon,
  updateSettings,
} from "./lib/tauriApi";
import type {
  Addon,
  AddonProfile,
  AppSettings,
  AppUpdateInfo,
  BlenderInstallation,
  ActionResult,
  DownloadProgressEvent,
  HistoryEntry,
  InstalledAddon,
  LangPackProgressEvent,
  LanguagePackStatus,
  ReleaseNotes,
  SortMode,
  TaskQueueItem,
} from "./types";

function formatNowStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function App() {
  const [addons, setAddons] = useState<Addon[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string>("");
  const [railTab, setRailTab] = useState<RailTab>("home");
  const [selectedCategory, setSelectedCategory] = useState<string>(ALL_CATEGORIES_KEY);
  const [query, setQuery] = useState<string>("");
  const [priceFilter, setPriceFilter] = useState<"all" | "free" | "paid">("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "github" | "extensions">("all");
  const [selectedCollection, setSelectedCollection] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState<number>(60);
  const [sortMode, setSortMode] = useState<SortMode>("popular");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selectedAddonId, setSelectedAddonId] = useState<string | null>(null);

  const [detectedBlenders, setDetectedBlenders] = useState<BlenderInstallation[]>([]);
  const [installedAddons, setInstalledAddons] = useState<InstalledAddon[]>([]);
  const [loadingInstalled, setLoadingInstalled] = useState<boolean>(false);

  const [settings, setSettings] = useState<AppSettings>({
    manualBlenders: [],
    selectedBlenderPath: null,
    downloadDir: null,
    preferKorean: false,
    favorites: [],
    githubToken: null,
    hasGithubToken: false,
    githubTokenUnreadable: false,
    seenRecentIds: [],
    theme: "light",
    collections: {},
    addonNotes: {},
    customAddons: [],
    addonProfiles: [],
    recentViewedIds: [],
    activityHistory: [],
    releaseRepo: null,
    onboardingCompleted: true,
    language: "en",
  });

  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const settingsLoaded = useRef(false);

  const [syncing, setSyncing] = useState<boolean>(false);
  const [batchInstalling, setBatchInstalling] = useState<boolean>(false);
  const [updatingAll, setUpdatingAll] = useState<boolean>(false);
  const [loadingTop5, setLoadingTop5] = useState<boolean>(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  // Settings aren't loaded yet here, so the first message follows the OS language.
  const [statusMessage, setStatusMessage] = useState<string>(() =>
    tr(detectSystemLanguage(), "Loading catalog...", "카탈로그를 불러오는 중...")
  );
  const [detailStatus, setDetailStatus] = useState<string>("");
  const [progress, setProgress] = useState<DownloadProgressEvent | null>(null);
  const [taskQueue, setTaskQueue] = useState<TaskQueueItem[]>([]);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(false);
  const [homeRevealing, setHomeRevealing] = useState<boolean>(false);
  const [appUpdateBanner, setAppUpdateBanner] = useState<AppUpdateInfo | null>(null);
  const [languagePacks, setLanguagePacks] = useState<LanguagePackStatus[]>([]);
  const [activeLangPack, setActiveLangPack] = useState<Record<string, string>>({});
  const [langPackProgress, setLangPackProgress] = useState<LangPackProgressEvent | null>(null);
  const [installedOpen, setInstalledOpen] = useState<boolean>(false);
  const [dragHover, setDragHover] = useState<boolean>(false);

  const [previewCache, setPreviewCache] = useState<Record<string, string[]>>({});
  const [loadingPreviewsFor, setLoadingPreviewsFor] = useState<string | null>(null);
  const [releaseNotesCache, setReleaseNotesCache] = useState<Record<string, ReleaseNotes | null>>({});
  const [loadingReleaseNotesFor, setLoadingReleaseNotesFor] = useState<string | null>(null);

  const fetchedPopCategories = useRef<Set<string>>(new Set());
  const releaseLookupIds = useRef<Set<string>>(new Set());
  const releaseLookupPaused = useRef(false);
  const addonsRef = useRef<Addon[]>([]);
  addonsRef.current = addons;
  const installedAddonsRef = useRef<InstalledAddon[]>([]);
  installedAddonsRef.current = installedAddons;
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const catBarRef = useRef<HTMLDivElement | null>(null);
  const activeTheme: "light" | "dark" = settings.theme === "dark" ? "dark" : "light";
  const activeLang = settings.language || "en";
  const ui = getUiStrings(activeLang);

  // Set during render (not in an effect) so code outside components sees the
  // new language before any child renders or handler runs.
  setCurrentLanguage(activeLang);

  useEffect(() => {
    document.documentElement.lang = activeLang;
  }, [activeLang]);


  // Merge user custom GitHub add-ons with remote catalog
  const allAddons = useMemo(() => {
    const customs = settings.customAddons ?? [];
    if (customs.length === 0) return addons;
    const seen = new Set(customs.map((c) => c.id));
    return [...customs, ...addons.filter((a) => !seen.has(a.id))];
  }, [addons, settings.customAddons]);

  const combinedBlenders = useMemo(() => {
    const seen = new Set<string>();
    const list: BlenderInstallation[] = [];
    for (const b of [...detectedBlenders, ...settings.manualBlenders]) {
      if (!seen.has(b.executablePath)) {
        seen.add(b.executablePath);
        list.push(b);
      }
    }
    return list;
  }, [detectedBlenders, settings.manualBlenders]);

  const activeBlenderPath = useMemo(() => {
    if (
      settings.selectedBlenderPath &&
      combinedBlenders.some((b) => b.executablePath === settings.selectedBlenderPath)
    ) {
      return settings.selectedBlenderPath;
    }
    return combinedBlenders[0]?.executablePath ?? "";
  }, [combinedBlenders, settings.selectedBlenderPath]);

  const activeBlender = useMemo(
    () => combinedBlenders.find((b) => b.executablePath === activeBlenderPath) ?? null,
    [combinedBlenders, activeBlenderPath]
  );

  const activeBlenderRef = useRef<BlenderInstallation | null>(null);
  activeBlenderRef.current = activeBlender;

  const favoriteIds = useMemo(
    () => new Set(settings.favorites ?? []),
    [settings.favorites]
  );

  const collectionNames = useMemo(
    () => Object.keys(settings.collections ?? {}).sort((a, b) => a.localeCompare(b)),
    [settings.collections]
  );

  const addonCollectionsMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const [colName, ids] of Object.entries(settings.collections ?? {})) {
      for (const id of ids) {
        const list = map.get(id) ?? [];
        list.push(colName);
        map.set(id, list);
      }
    }
    return map;
  }, [settings.collections]);

  const recentViewedAddons = useMemo(() => {
    const byId = new Map(allAddons.map((a) => [a.id, a]));
    const list: Addon[] = [];
    for (const id of settings.recentViewedIds ?? []) {
      const found = byId.get(id);
      if (found) list.push(found);
    }
    return list;
  }, [allAddons, settings.recentViewedIds]);

  const addonUpdates = useMemo<AddonUpdate[]>(() => {
    if (installedAddons.length === 0) return [];
    const out: AddonUpdate[] = [];
    for (const addon of allAddons) {
      if (!addon.isGithub && !addon.downloadInfo?.canDirectDownload) continue;
      const installed = findInstalledAddon(addon, installedAddons);
      if (installed && hasAvailableUpdate(addon, installed)) out.push({ addon, installed });
    }
    return out;
  }, [allAddons, installedAddons]);

  const seenRecentSet = useMemo(
    () => new Set(settings.seenRecentIds ?? []),
    [settings.seenRecentIds]
  );

  const unseenRecentCount = useMemo(
    () => allAddons.filter((a) => a.isRecent && !seenRecentSet.has(a.id)).length,
    [allAddons, seenRecentSet]
  );

  const scopedByRail = useMemo(() => {
    if (railTab === "addons") return allAddons.filter((a) => a.section === "Add-ons");
    if (railTab === "ai") return allAddons.filter((a) => a.section === "AI & MCP");
    return allAddons;
  }, [allAddons, railTab]);

  const categories = useMemo(
    () => computeCategoryCounts(scopedByRail, priceFilter),
    [scopedByRail, priceFilter]
  );

  const filteredAddons = useMemo(() => {
    const base = filterAndSortAddons(scopedByRail, {
      category: selectedCategory,
      query,
      priceFilter,
      sourceFilter,
      favoritesOnly: railTab === "favorites" && !selectedCollection,
      recentOnly: railTab === "recent",
      favoriteIds,
      sortMode,
      translatedDescriptions: activeLangPack,
    });
    let out = base;
    if (railTab === "favorites" && selectedCollection) {
      const colIds = new Set(settings.collections?.[selectedCollection] ?? []);
      out = out.filter((a) => colIds.has(a.id));
    }
    return out;
  }, [
    scopedByRail,
    selectedCategory,
    query,
    priceFilter,
    sourceFilter,
    railTab,
    selectedCollection,
    settings.collections,
    favoriteIds,
    sortMode,
    activeLangPack,
  ]);

  const showShowcase =
    railTab === "home" &&
    selectedCategory === ALL_CATEGORIES_KEY &&
    query.trim().length === 0 &&
    priceFilter === "all" &&
    sourceFilter === "all";

  useEffect(() => {
    setVisibleLimit(60);
  }, [
    railTab,
    selectedCategory,
    query,
    priceFilter,
    sourceFilter,
    selectedCollection,
    sortMode,
  ]);


  useEffect(() => {
    if (!selectedAddonId || settingsOpen || installedOpen || onboardingOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "ArrowDown" && e.key !== "ArrowUp") {
        return;
      }
      const idx = filteredAddons.findIndex((a) => a.id === selectedAddonId);
      if (idx < 0) return;
      const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
      const next = filteredAddons[idx + delta];
      if (next) {
        e.preventDefault();
        handleSelectAddon(next);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedAddonId, settingsOpen, installedOpen, onboardingOpen, filteredAddons]);


  const topRankMap = useMemo(() => {
    const map = new Map<string, number>();
    if (query.trim().length > 0 || railTab === "favorites" || railTab === "recent") {
      return map;
    }
    const sorted = [...filteredAddons].sort((a, b) => {
      const scoreA = (a.githubStars ?? -1) * 10 + (a.isGithub ? 1 : 0);
      const scoreB = (b.githubStars ?? -1) * 10 + (b.isGithub ? 1 : 0);
      return scoreB - scoreA;
    });
    sorted.slice(0, 5).forEach((item, idx) => {
      map.set(item.id, idx + 1);
    });
    return map;
  }, [filteredAddons, query, railTab]);

  const selectedAddon = useMemo(
    () => allAddons.find((a) => a.id === selectedAddonId) ?? null,
    [allAddons, selectedAddonId]
  );

  const selectedInstalled = useMemo(
    () => (selectedAddon ? findInstalledAddon(selectedAddon, installedAddons) : null),
    [selectedAddon, installedAddons]
  );

  async function persistSettings(next: AppSettings) {
    if (!settingsLoaded.current) return;
    const safe = { ...next, githubToken: null };
    settingsRef.current = safe;
    setSettings(safe);
    await updateSettings(safe);
  }

  async function recordHistory(
    action: string,
    addonName: string,
    detail: string,
    addonId?: string
  ) {
    const entry: HistoryEntry = {
      timestamp: formatNowStamp(),
      action,
      addonName,
      addonId: addonId ?? null,
      detail,
    };
    const cur = settingsRef.current;
    const nextHistory = [entry, ...(cur.activityHistory ?? [])].slice(0, 50);
    await persistSettings({ ...cur, activityHistory: nextHistory });
  }

  function handleSelectAddon(item: Addon) {
    setSelectedAddonId(item.id);
    setDetailStatus("");
    const cur = settingsRef.current;
    const prevRecent = cur.recentViewedIds ?? [];
    if (prevRecent[0] !== item.id) {
      const nextRecent = [
        item.id,
        ...prevRecent.filter((id) => id !== item.id),
      ].slice(0, 20);
      void persistSettings({ ...cur, recentViewedIds: nextRecent });
    }
  }

  async function blenderClosedOrWarn(): Promise<boolean> {
    try {
      if (!(await isBlenderRunning())) return true;
    } catch (err) {
      const warn = tr(
        activeLang,
        `Could not check whether Blender is running: ${String(err)}`,
        `블렌더 실행 여부를 확인하지 못했습니다: ${String(err)}`
      );
      setStatusMessage(warn);
      setDetailStatus(warn);
      return false;
    }
    const warn = tr(
      activeLang,
      "Blender is running. Close Blender, then try again.",
      "블렌더가 실행 중입니다. 블렌더를 종료한 뒤 다시 시도해 주세요."
    );
    setStatusMessage(warn);
    setDetailStatus(warn);
    return false;
  }

  async function syncInstalledReleaseInfo(installed: InstalledAddon[], force = false) {
    if (force) releaseLookupPaused.current = false;
    if (!force && releaseLookupPaused.current) return;
    const catalog = [...(settingsRef.current.customAddons ?? []), ...addonsRef.current];
    const targets = catalog.filter((addon) => {
      if (!findInstalledAddon(addon, installed)) return false;
      if (!addon.isGithub && !addon.githubRepo) return false;
      if (!force && releaseLookupIds.current.has(addon.id)) return false;
      const tag = addon.downloadInfo?.releaseTag?.trim();
      const branchOnly = addon.downloadInfo?.strategy === "github_branch";
      return force || !tag || branchOnly;
    });
    if (targets.length === 0) return;
    try {
      const resolved = await refreshReleaseInfo(targets, force);
      const byId = new Map(resolved.items);
      for (const addon of targets) {
        if (byId.has(addon.id)) releaseLookupIds.current.add(addon.id);
        else releaseLookupIds.current.delete(addon.id);
      }
      if (resolved.rateLimited) {
        releaseLookupPaused.current = true;
        setStatusMessage(
          tr(
            activeLang,
            "GitHub rate limit reached while checking updates. Refresh the library after adding a token or waiting.",
            "업데이트 확인 중 GitHub 요청 한도에 도달했습니다. 토큰을 넣거나 잠시 뒤 라이브러리를 새로고침해 주세요."
          )
        );
      }
      if (byId.size === 0) return;
      setAddons((prev) =>
        prev.map((addon) => {
          const info = byId.get(addon.id);
          return info ? { ...addon, downloadInfo: info } : addon;
        })
      );
      const cur = settingsRef.current;
      const custom = cur.customAddons ?? [];
      if (custom.some((addon) => byId.has(addon.id))) {
        await persistSettings({
          ...cur,
          customAddons: custom.map((addon) => {
            const info = byId.get(addon.id);
            return info ? { ...addon, downloadInfo: info } : addon;
          }),
        });
      }
    } catch (err) {
      releaseLookupPaused.current = true;
      setStatusMessage(
        tr(activeLang, `Could not check add-on updates: ${String(err)}`, `애드온 업데이트를 확인하지 못했습니다: ${String(err)}`)
      );
    }
  }

  async function refreshInstalledList(blender: BlenderInstallation | null, forceReleaseLookup = false) {
    if (!blender) {
      setInstalledAddons([]);
      return;
    }
    setLoadingInstalled(true);
    try {
      const list = await listInstalledAddons(blender);
      setInstalledAddons(list);
      void syncInstalledReleaseInfo(list, forceReleaseLookup);
    } catch (err) {
      setInstalledAddons([]);
      setStatusMessage(tr(activeLang, `Error listing installed add-ons: ${String(err)}`, `설치된 애드온 조회 오류: ${String(err)}`));
    } finally {
      setLoadingInstalled(false);
    }
  }

  useEffect(() => {
    let unlistenDl: (() => void) | undefined;
    let unlistenSync: (() => void) | undefined;
    let unlistenDrop: (() => void) | undefined;
    let unlistenTr: (() => void) | undefined;
    let unlistenLpProg: (() => void) | undefined;
    let unlistenLpEnt: (() => void) | undefined;

    (async () => {
      try {
        const [{ payload: catalog, fromCache }, loadedSettings, detected, packs] = await Promise.all([
          loadInitialCatalog(),
          getSettings(),
          detectBlenders(),
          listLanguagePacks(),
        ]);
        setLanguagePacks(packs);
        const initLang = loadedSettings.language || "en";
        if (initLang !== "en") {
          loadLanguagePack(initLang).then((m) => setActiveLangPack(m)).catch(() => {});
        }
        setAddons(catalog.addons);
        setUpdatedAt(catalog.updatedAt);
        settingsRef.current = loadedSettings;
        setSettings(loadedSettings);
        settingsLoaded.current = true;
        // This effect's closure still holds the pre-load activeLang, so use the loaded one.
        const startLang = loadedSettings.language || "en";
        setCurrentLanguage(startLang);
        setDetectedBlenders(detected);
        if (!loadedSettings.onboardingCompleted) {
          setOnboardingOpen(true);
        }
        // Empty repo → backend falls back to the official soolimcdev/ABlend_Manager releases.
        checkAppUpdate((loadedSettings.releaseRepo ?? "").trim())
          .then((info) => {
            if (info.hasUpdate) setAppUpdateBanner(info);
          })
          .catch(() => {});

        if (!fromCache) {
          // First launch on a new PC: show bundled samples immediately, then auto-sync full live catalog
          setSyncing(true);
          setStatusMessage(tr(startLang, "First launch. Loading the full list from GitHub and official Blender Extensions...", "첫 실행입니다. GitHub 및 공식 Blender Extensions 전체 목록을 불러오는 중..."));
          try {
            const live = await refreshCatalog(false);
            fetchedPopCategories.current.clear();
      releaseLookupIds.current.clear();
      releaseLookupPaused.current = false;
            setAddons(live.addons);
      void syncInstalledReleaseInfo(installedAddonsRef.current, true);
            setUpdatedAt(live.updatedAt);
            if (live.warnings?.length) setStatusMessage(live.warnings.join(" "));
            const remainKo = live.addons.filter(
              (a) => a.description && !a.descriptionKo
            ).length;
            if (startLang === "ko" && remainKo > 0) {
              setStatusMessage(
                tr(startLang, `Loaded ${live.count} add-ons. Translating ${remainKo} into Korean, including official extensions...`, `전체 ${live.count}개 로드 완료, 공식 확장 포함 ${remainKo}개 한국어 번역 중...`)
              );
              void translateMissingAddons()
                .then((translated) => {
                  if (translated) {
                    setAddons(translated.addons);
                    setUpdatedAt(translated.updatedAt);
                    setStatusMessage(
                      tr(startLang, `Korean translation done for ${translated.addons.length} add-ons`, `총 ${translated.addons.length}개 애드온 한국어 번역 완료`)
                    );
                  }
                })
                .catch((err) => {
                  setStatusMessage(
                    tr(startLang, `Korean translation failed: ${String(err)}`, `한국어 번역 실패: ${String(err)}`)
                  );
                });
            } else {
              setStatusMessage(
                live.warnings?.length
                  ? live.warnings.join(" ")
                  : tr(startLang, `Synced ${live.count} add-ons`, `총 ${live.count}개 애드온 동기화 완료`)
              );
            }
          } catch {
            setStatusMessage(
              tr(startLang, `Loaded ${catalog.addons.length} built-in add-ons. Check your network, then press Refresh at the top to get the full list.`, `기본 ${catalog.addons.length}개 로드됨. 네트워크 확인 후 상단 새로고침을 눌러 전체 목록을 받아주세요.`)
            );
          } finally {
            setSyncing(false);
          }
        } else {
          const missingKo = catalog.addons.filter(
            (a) => a.description && !a.descriptionKo
          ).length;

          if (startLang === "ko" && missingKo > 0) {
            setStatusMessage(
              tr(startLang, `Loaded ${catalog.addons.length} add-ons. Translating ${missingKo} into Korean, including official extensions...`, `총 ${catalog.addons.length}개 로드됨 — 공식 확장 포함 ${missingKo}개 한국어 번역 중...`)
            );
            void translateMissingAddons()
              .then((translated) => {
                if (translated) {
                  setAddons(translated.addons);
                  setUpdatedAt(translated.updatedAt);
                  setStatusMessage(
                    tr(startLang, `Korean translation done for ${translated.addons.length} add-ons`, `총 ${translated.addons.length}개 애드온 한국어 번역 완료`)
                  );
                }
              })
              .catch((err) => {
                setStatusMessage(
                  tr(startLang, `Korean translation failed: ${String(err)}`, `한국어 번역 실패: ${String(err)}`)
                );
              });
          } else {
            setStatusMessage(
              tr(startLang, `Loaded ${catalog.addons.length} add-ons. Drag a .zip file onto the window to install it right away.`, `총 ${catalog.addons.length}개 애드온 로드 완료. .zip 파일을 창에 끌어다 놓아 바로 설치할 수 있습니다.`)
            );
          }
          if (catalog.warnings?.length) setStatusMessage(catalog.warnings.join(" "));
          const cacheAgeMs = Date.now() - Date.parse(catalog.updatedAt);
          if (Number.isFinite(cacheAgeMs) && cacheAgeMs > 12 * 60 * 60 * 1000) {
            setSyncing(true);
            void refreshCatalog(false)
              .then((payload) => {
                setAddons(payload.addons);
                setUpdatedAt(payload.updatedAt);
                if (payload.warnings?.length) setStatusMessage(payload.warnings.join(" "));
              })
              .catch(() => {})
              .finally(() => setSyncing(false));
          }
        }
      } catch (err) {
        setStatusMessage(tr(detectSystemLanguage(), `Startup load error: ${String(err)}`, `초기 로드 오류: ${String(err)}`));
      }
    })();

    listenDownloadProgress((ev) => {
      setProgress(ev);
      setTaskQueue((prev) =>
        prev.map((item) => {
          if (item.addonId !== ev.addonId) return item;
          if (item.status === "done" || item.status === "error") return item;
          const nextStatus: TaskQueueItem["status"] =
            ev.status === "installing"
              ? "installing"
              : ev.status === "done"
                ? "done"
                : ev.status === "error"
                  ? "error"
                  : "downloading";
          return {
            ...item,
            status: nextStatus,
            downloaded: ev.downloaded,
            total: ev.total ?? item.total,
          };
        })
      );
    }).then((fn) => {
      unlistenDl = fn;
    });
    listenSyncStatus((msg) => setStatusMessage(msg)).then((fn) => {
      unlistenSync = fn;
    });
    listenAddonsTranslated((pairs) => {
      if (!pairs.length) return;
      const map = new Map(pairs);
      setAddons((prev) =>
        prev.map((a) => {
          const ko = map.get(a.id);
          return ko ? { ...a, descriptionKo: ko } : a;
        })
      );
    }).then((fn) => {
      unlistenTr = fn;
    });
    listenLangPackProgress((ev) => {
      setLangPackProgress(ev.done ? null : ev);
      if (ev.done) {
        listLanguagePacks().then(setLanguagePacks).catch(() => {});
      }
    }).then((fn) => {
      unlistenLpProg = fn;
    });
    listenLangPackEntries(([packLang, entries]) => {
      if (settingsRef.current.language !== packLang || !entries.length) return;
      setActiveLangPack((prev) => {
        const next = { ...prev };
        for (const [id, text] of entries) next[id] = text;
        return next;
      });
    }).then((fn) => {
      unlistenLpEnt = fn;
    });
    listenFileDrop({
      onHover: (active) => setDragHover(active),
      onDrop: (paths) => {
        void handleDroppedFiles(paths);
      },
    }).then((fn) => {
      unlistenDrop = fn;
    });

    return () => {
      if (unlistenDl) unlistenDl();
      if (unlistenSync) unlistenSync();
      if (unlistenDrop) unlistenDrop();
      if (unlistenTr) unlistenTr();
      if (unlistenLpProg) unlistenLpProg();
      if (unlistenLpEnt) unlistenLpEnt();
    };
  }, []);

  // Lazy translate & preview fetch on selection
  useEffect(() => {
    if (!selectedAddon) return;
    let cancelled = false;

    if (settingsRef.current.language === "ko" && !selectedAddon.descriptionKo && selectedAddon.description.trim()) {
      translateSingleAddon(selectedAddon.id, selectedAddon.description)
        .then((ko) => {
          if (!cancelled && ko) {
            setAddons((prev) =>
              prev.map((a) =>
                a.id === selectedAddon.id ? { ...a, descriptionKo: ko } : a
              )
            );
          }
        })
        .catch(() => {});
    }

    if (!(selectedAddon.id in previewCache)) {
      setLoadingPreviewsFor(selectedAddon.id);
      fetchAddonPreviews(selectedAddon)
        .then((imgs) => {
          if (!cancelled) {
            setPreviewCache((prev) => ({ ...prev, [selectedAddon.id]: imgs }));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setPreviewCache((prev) => ({ ...prev, [selectedAddon.id]: [] }));
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoadingPreviewsFor((cur) => (cur === selectedAddon.id ? null : cur));
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [selectedAddon?.id]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", activeTheme);
  }, [activeTheme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.key === "Escape") {
        if (settingsOpen) setSettingsOpen(false);
        else if (installedOpen) setInstalledOpen(false);
        else if (selectedAddonId) setSelectedAddonId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen, installedOpen, selectedAddonId]);

  useEffect(() => {
    void refreshInstalledList(activeBlender);
  }, [activeBlender?.executablePath]);

  useEffect(() => {
    if (installedAddons.length === 0 || addons.length === 0) return;
    void syncInstalledReleaseInfo(installedAddons);
  }, [installedAddons, addons]);

  useEffect(() => {
    if (addons.length === 0) return;
    if (fetchedPopCategories.current.has(selectedCategory)) return;

    const needsFetch = addons.some(
      (a) =>
        (selectedCategory === ALL_CATEGORIES_KEY || a.category === selectedCategory) &&
        a.isGithub &&
        a.githubStars == null
    );
    if (!needsFetch) {
      fetchedPopCategories.current.add(selectedCategory);
      return;
    }

    fetchedPopCategories.current.add(selectedCategory);
    setLoadingTop5(true);
    fetchCategoryPopularity(selectedCategory)
      .then((updated) => {
        if (updated) {
          setAddons(updated.addons);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingTop5(false));
  }, [selectedCategory, addons.length]);

  async function handleDroppedFiles(paths: string[]) {
    const zipPaths = paths.filter((p) => p.toLowerCase().endsWith(".zip"));
    if (zipPaths.length === 0) {
      setStatusMessage(tr(activeLang, "None of the dropped files is a .zip add-on.", "드롭된 파일 중 .zip 애드온 파일이 없습니다."));
      return;
    }
    const blender = activeBlenderRef.current;
    if (!blender) {
      setStatusMessage(
        tr(activeLang, "ZIP install failed: add a Blender path in Settings first.", "ZIP 설치 실패: 먼저 환경 설정에서 블렌더 경로를 등록해 주세요.")
      );
      return;
    }
    if (batchInstalling || updatingAll || busyMessage !== null) {
      setStatusMessage(tr(activeLang, "Another install or update is already running.", "이미 다른 설치 또는 업데이트 작업이 진행 중입니다."));
      return;
    }
    if (!(await blenderClosedOrWarn())) return;
    setBusyMessage(tr(activeLang, "Installing dropped ZIP files...", "드롭한 ZIP 파일을 설치하는 중..."));
    try {

    const qItems: TaskQueueItem[] = zipPaths.map((zp, idx) => ({
      id: `drop-${Date.now()}-${idx}`,
      addonId: zp,
      name: zp.split(/[\\/]/).pop() ?? zp,
      status: "queued",
    }));
    setTaskQueue(qItems);

    let okCount = 0;
    for (let i = 0; i < zipPaths.length; i++) {
      const zp = zipPaths[i];
      const fname = zp.split(/[\\/]/).pop() ?? zp;
      const qId = qItems[i].id;
      setTaskQueue((prev) =>
        prev.map((it) => (it.id === qId ? { ...it, status: "installing" } : it))
      );
      setStatusMessage(tr(activeLang, `Installing ZIP (${i + 1}/${zipPaths.length}): ${fname}`, `ZIP 설치 중 (${i + 1}/${zipPaths.length}): ${fname}`));
      try {
        const res = await installLocalZip(blender, zp);
        if (res.success) {
          okCount += 1;
          await recordHistory("install", fname, res.message);
        }
        setTaskQueue((prev) =>
          prev.map((it) =>
            it.id === qId
              ? {
                  ...it,
                  status: res.success ? "done" : "error",
                  message: res.success ? tr(activeLang, "Installed", "설치 완료") : res.message,
                }
              : it
          )
        );
        setStatusMessage(res.message);
      } catch (err) {
        setTaskQueue((prev) =>
          prev.map((it) =>
            it.id === qId ? { ...it, status: "error", message: String(err) } : it
          )
        );
        setStatusMessage(tr(activeLang, `ZIP install error: ${String(err)}`, `ZIP 설치 오류:${String(err)}`));
      }
    }
      if (okCount > 0) {
        await refreshInstalledList(blender);
        setStatusMessage(
          tr(activeLang, `Installed ${okCount}/${zipPaths.length} ZIPs in Blender ${blender.version}`, `ZIP ${okCount}/${zipPaths.length}개 Blender ${blender.version}에 설치 완료`)
        );
      }
    } finally {
      setBusyMessage(null);
    }
  }

  async function handleInstallLocalZipPath(zipPath: string): Promise<ActionResult> {
    if (batchInstalling || updatingAll || busyMessage !== null) {
      return {
        ok: false,
        message: tr(activeLang, "Another install or update is already running.", "이미 다른 설치 또는 업데이트 작업이 진행 중입니다."),
      };
    }
    if (!activeBlender) {
      return {
        ok: false,
        message: tr(activeLang, "Set a Blender path to install into first.", "먼저 설치할 블렌더 경로를 설정해 주세요."),
      };
    }
    if (!(await blenderClosedOrWarn())) {
      return {
        ok: false,
        message: tr(activeLang, "Blender must be closed before this ZIP can be installed.", "이 ZIP을 설치하려면 블렌더를 종료해야 합니다."),
      };
    }
    setBusyMessage(tr(activeLang, "Installing the selected ZIP...", "선택한 ZIP을 설치하는 중..."));
    try {
      const res = await installLocalZip(activeBlender, zipPath);
      if (res.success) {
        const fname = zipPath.split(/[\\/]/).pop() ?? zipPath;
        await recordHistory("install", fname, res.message);
        await refreshInstalledList(activeBlender);
      }
      setStatusMessage(res.message);
      return { ok: res.success, message: res.message };
    } catch (err) {
      return { ok: false, message: tr(activeLang, `Install failed: ${String(err)}`, `설치 실패: ${String(err)}`) };
    } finally {
      setBusyMessage(null);
    }
  }

  async function handleToggleFavorite(addonId: string) {
    const cur = settingsRef.current;
    const current = cur.favorites ?? [];
    const nextFavs = current.includes(addonId)
      ? current.filter((id) => id !== addonId)
      : [...current, addonId];
    await persistSettings({ ...cur, favorites: nextFavs });
  }

  async function handleAddToCollection(addonId: string, collectionName: string) {
    const trimmed = collectionName.trim();
    if (!trimmed) return;
    const cur = settingsRef.current;
    const prev = cur.collections ?? {};
    const list = prev[trimmed] ?? [];
    if (list.includes(addonId)) return;
    const nextCols = { ...prev, [trimmed]: [...list, addonId] };
    await persistSettings({ ...cur, collections: nextCols });
    setStatusMessage(tr(activeLang, `Added to collection '${trimmed}'.`, `'${trimmed}' 컬렉션에 추가했습니다.`));
  }

  async function handleRemoveFromCollection(addonId: string, collectionName: string) {
    const cur = settingsRef.current;
    const prev = cur.collections ?? {};
    const list = (prev[collectionName] ?? []).filter((id) => id !== addonId);
    const nextCols = { ...prev, [collectionName]: list };
    await persistSettings({ ...cur, collections: nextCols });
  }

  async function handleDeleteCollection(collectionName: string) {
    const cur = settingsRef.current;
    const nextCols = { ...(cur.collections ?? {}) };
    delete nextCols[collectionName];
    if (selectedCollection === collectionName) {
      setSelectedCollection(null);
    }
    await persistSettings({ ...cur, collections: nextCols });
    setStatusMessage(tr(activeLang, `Deleted collection '${collectionName}'.`, `'${collectionName}' 컬렉션을 삭제했습니다.`));
  }

  async function handleSaveNote(addonId: string, note: string) {
    const cur = settingsRef.current;
    const nextNotes = { ...(cur.addonNotes ?? {}) };
    if (note.trim()) {
      nextNotes[addonId] = note;
    } else {
      delete nextNotes[addonId];
    }
    await persistSettings({ ...cur, addonNotes: nextNotes });
  }

  async function handleAddCustomGithubAddon(
    repoUrl: string,
    category: string
  ): Promise<ActionResult> {
    try {
      const created = await fetchCustomGithubAddon(repoUrl, category);
      const cur = settingsRef.current;
      const existing = cur.customAddons ?? [];
      if (existing.some((a) => a.id === created.id)) {
        return {
          ok: false,
          message: tr(activeLang, "This GitHub add-on is already added.", "이미 등록된 GitHub 애드온입니다."),
        };
      }
      await persistSettings({
        ...cur,
        customAddons: [created, ...existing],
      });
      setSelectedAddonId(created.id);
      const msg = tr(
        activeLang,
        `Added GitHub add-on '${created.name}' to the catalog.`,
        `'${created.name}' GitHub 애드온을 카탈로그에 등록했습니다.`
      );
      setStatusMessage(msg);
      return { ok: true, message: msg };
    } catch (err) {
      return { ok: false, message: String(err) };
    }
  }

  async function handleRemoveCustomAddon(addonId: string) {
    const cur = settingsRef.current;
    const next = (cur.customAddons ?? []).filter((a) => a.id !== addonId);
    await persistSettings({ ...cur, customAddons: next });
    if (selectedAddonId === addonId) setSelectedAddonId(null);
    setStatusMessage(tr(activeLang, "Removed the add-on you added.", "직접 등록한 애드온을 제거했습니다."));
  }

  async function handleSaveProfile(name: string) {
    const enabledMods = installedAddons
      .filter((a) => a.isUserAddon && a.enabled)
      .map((a) => a.module);
    const cur = settingsRef.current;
    const prev = (cur.addonProfiles ?? []).filter((p) => p.name !== name);
    const next: AddonProfile[] = [...prev, { name, enabledModules: enabledMods }];
    await persistSettings({ ...cur, addonProfiles: next });
    setStatusMessage(
      tr(activeLang, `Saved profile '${name}' (${enabledMods.length} enabled add-ons)`, `작업 프로필 '${name}' 저장 완료 (활성 애드온 ${enabledMods.length}개)`)
    );
  }

  async function handleApplyProfile(profile: AddonProfile) {
    if (!activeBlender) return;
    if (!(await blenderClosedOrWarn())) return;
    const msg = await applyAddonProfile(
      activeBlender,
      profile.name,
      profile.enabledModules
    );
    setStatusMessage(msg);
    await recordHistory("profile", profile.name, msg);
    await refreshInstalledList(activeBlender);
  }

  async function handleDeleteProfile(name: string) {
    const cur = settingsRef.current;
    const next = (cur.addonProfiles ?? []).filter((p) => p.name !== name);
    await persistSettings({ ...cur, addonProfiles: next });
    setStatusMessage(tr(activeLang, `Deleted profile '${name}'.`, `프로필 '${name}'을(를) 삭제했습니다.`));
  }

  async function handleBackupBlender(): Promise<string> {
    if (!activeBlender) return tr(activeLang, "No Blender is selected.", "선택된 블렌더가 없습니다.");
    if (!(await blenderClosedOrWarn())) {
      return tr(activeLang, "Blender is running. Close Blender, then try again.", "블렌더가 실행 중입니다. 블렌더를 종료한 뒤 다시 시도해 주세요.");
    }
    try {
      const res = await backupBlenderProfile(activeBlender);
      setStatusMessage(res.message);
      await recordHistory("backup", `Blender ${activeBlender.version}`, res.message);
      return res.message;
    } catch (err) {
      return tr(activeLang, `Backup failed: ${String(err)}`, `백업 실패: ${String(err)}`);
    }
  }

  async function handleRestoreBlender(zipPath: string): Promise<string> {
    if (!activeBlender) return tr(activeLang, "No Blender is selected.", "선택된 블렌더가 없습니다.");
    if (!(await blenderClosedOrWarn())) {
      return tr(activeLang, "Blender is running. Close Blender, then try again.", "블렌더가 실행 중입니다. 블렌더를 종료한 뒤 다시 시도해 주세요.");
    }
    try {
      const msg = await restoreBlenderProfile(activeBlender, zipPath);
      setStatusMessage(msg);
      await recordHistory("backup", `Blender ${activeBlender.version}`, msg);
      await refreshInstalledList(activeBlender);
      return msg;
    } catch (err) {
      return tr(activeLang, `Restore failed: ${String(err)}`, `복원 실패: ${String(err)}`);
    }
  }

  async function handleChangeDownloadDir(dirPath: string) {
    const cur = settingsRef.current;
    await persistSettings({ ...cur, downloadDir: dirPath });
    setStatusMessage(tr(activeLang, `Download cache folder changed: ${dirPath}`, `다운로드 캐시 폴더 변경됨: ${dirPath}`));
  }

  async function handleClearDownloadCache(): Promise<string> {
    const msg = await clearDownloadCache();
    setStatusMessage(msg);
    return msg;
  }

  async function handleFetchReleaseNotes(addon: Addon) {
    setLoadingReleaseNotesFor(addon.id);
    try {
      const notes = await fetchReleaseNotes(addon);
      setReleaseNotesCache((prev) => ({ ...prev, [addon.id]: notes }));
      if (!notes) {
        setDetailStatus(tr(activeLang, "This repository has no published release notes.", "이 저장소에는 등록된 공식 릴리즈 노트가 없습니다."));
      }
    } catch (err) {
      setDetailStatus(tr(activeLang, `Failed to load release notes: ${String(err)}`, `릴리즈 노트 조회 실패: ${String(err)}`));
    } finally {
      setLoadingReleaseNotesFor((cur) => (cur === addon.id ? null : cur));
    }
  }

  async function runBatchInstall(targets: Addon[], label: string, actionType: "install" | "update") {
    if (batchInstalling || updatingAll || busyMessage !== null) {
      setStatusMessage(tr(activeLang, "Another install or update is already running.", "이미 다른 설치 또는 업데이트 작업이 진행 중입니다."));
      return;
    }
    if (!activeBlender) {
      setStatusMessage(tr(activeLang, `${label} failed: set a Blender to install into first.`, `${label} 실패: 설치할 블렌더를 먼저 설정해 주세요.`));
      return;
    }
    if (!(await blenderClosedOrWarn())) return;
    if (targets.length === 0) {
      setStatusMessage(tr(activeLang, `${label}: no add-ons to process.`, `${label} 대상 애드온이 없습니다.`));
      return;
    }

    const qItems: TaskQueueItem[] = targets.map((a, idx) => ({
      id: `batch-${Date.now()}-${idx}`,
      addonId: a.id,
      name: a.name,
      status: "queued",
    }));
    setTaskQueue(qItems);

    let ok = 0;
    for (let i = 0; i < targets.length; i++) {
      const addon = targets[i];
      const qId = qItems[i].id;
      setTaskQueue((prev) =>
        prev.map((it) => (it.id === qId ? { ...it, status: "downloading" } : it))
      );
      setStatusMessage(tr(activeLang, `${label} (${i + 1}/${targets.length}): ${addon.name}...`, `${label} 중 (${i + 1}/${targets.length}): ${addon.name}...`));
      try {
        const [, res] = await downloadAndInstallAddon(addon, activeBlender, true);
        const success = Boolean(res?.success);
        if (success) {
          ok += 1;
          await recordHistory(
            actionType,
            addon.name,
            res?.message ?? tr(activeLang, `${label} done`, `${label} 완료`),
            addon.id
          );
        }
        setTaskQueue((prev) =>
          prev.map((it) =>
            it.id === qId
              ? {
                  ...it,
                  status: success ? "done" : "error",
                  message: success ? tr(activeLang, "Done", "완료") : res?.message ?? tr(activeLang, "Install failed", "설치 실패"),
                }
              : it
          )
        );
      } catch (err) {
        setTaskQueue((prev) =>
          prev.map((it) =>
            it.id === qId ? { ...it, status: "error", message: String(err) } : it
          )
        );
      }
    }

    await refreshInstalledList(activeBlender);
    setStatusMessage(
      tr(activeLang, `${label} done: ${ok}/${targets.length} succeeded (Blender ${activeBlender.version})`, `${label} 완료: ${ok}/${targets.length}개 성공 (Blender ${activeBlender.version})`)
    );
  }

  async function handleBatchInstallFavorites(collectionName?: string | null) {
    const idSet = collectionName
      ? new Set(settings.collections?.[collectionName] ?? [])
      : favoriteIds;
    const targets = allAddons.filter(
      (a) => idSet.has(a.id) && (a.isGithub || a.downloadInfo?.canDirectDownload)
    );
    setBatchInstalling(true);
    try {
      const label = collectionName
        ? tr(activeLang, `Install all in '${collectionName}'`, `'${collectionName}' 일괄 설치`)
        : tr(activeLang, "Install all favorites", "즐겨찾기 일괄 설치");
      await runBatchInstall(targets, label, "install");
    } finally {
      setBatchInstalling(false);
    }
  }

  async function handleUpdateAddons(targets?: Addon[]) {
    const list = targets ?? addonUpdates.map((u) => u.addon);
    const label = list.length === 1 ? tr(activeLang, `Update ${list[0].name}`, `${list[0].name} 업데이트`) : tr(activeLang, "Update all add-ons", "애드온 일괄 업데이트");
    setUpdatingAll(true);
    try {
      await runBatchInstall(list, label, "update");
    } finally {
      setUpdatingAll(false);
    }
  }

  function handleExportPreset() {
    const favAddons = allAddons.filter((a) => favoriteIds.has(a.id));
    const payload = {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      favorites: favAddons.map((a) => ({ id: a.id, name: a.name, url: a.url })),
      collections: settings.collections ?? {},
      addonNotes: settings.addonNotes ?? {},
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ablend-manager-preset.json";
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage(
      tr(activeLang, `Exported preset (${favAddons.length} favorites, ${collectionNames.length} collections) as JSON.`, `프리셋(즐겨찾기 ${favAddons.length}개, 컬렉션 ${collectionNames.length}개)을 JSON으로 내보냈습니다.`)
    );
  }

  async function handleImportPreset(file: File) {
    try {
      const raw = await file.text();
      const data = JSON.parse(raw) as {
        favorites?: Array<{ id?: string; name?: string }>;
        collections?: Record<string, string[]>;
        addonNotes?: Record<string, string>;
      };
      const cur = settingsRef.current;
      const imported = data.favorites ?? [];
      const matchedIds = new Set(cur.favorites ?? []);
      let added = 0;
      for (const entry of imported) {
        const found = allAddons.find(
          (a) =>
            (entry.id && a.id === entry.id) ||
            (entry.name && a.name.toLowerCase() === entry.name.toLowerCase())
        );
        if (found && !matchedIds.has(found.id)) {
          matchedIds.add(found.id);
          added += 1;
        }
      }
      const forbidden = new Set(["__proto__", "constructor", "prototype"]);
      const mergedCols: Record<string, string[]> = { ...(cur.collections ?? {}) };
      if (data.collections && typeof data.collections === "object" && !Array.isArray(data.collections)) {
        for (const [k, ids] of Object.entries(data.collections)) {
          if (forbidden.has(k) || !Array.isArray(ids)) continue;
          const safeIds = ids.filter((v): v is string => typeof v === "string");
          mergedCols[k] = Array.from(new Set([...(mergedCols[k] ?? []), ...safeIds]));
        }
      }
      const mergedNotes: Record<string, string> = { ...(cur.addonNotes ?? {}) };
      if (data.addonNotes && typeof data.addonNotes === "object" && !Array.isArray(data.addonNotes)) {
        for (const [k, v] of Object.entries(data.addonNotes)) {
          if (!forbidden.has(k) && typeof v === "string") {
            mergedNotes[k] = v;
          }
        }
      }
      await persistSettings({
        ...cur,
        favorites: Array.from(matchedIds),
        collections: mergedCols,
        addonNotes: mergedNotes,
      });
      setStatusMessage(tr(activeLang, `Preset imported: added ${added} favorites and merged collections and notes`, `프리셋 가져오기 완료: 즐겨찾기 ${added}개 추가 및 컬렉션/메모 병합됨`));
    } catch (err) {
      setStatusMessage(tr(activeLang, `Failed to read preset file: ${String(err)}`, `프리셋 파일 읽기 실패: ${String(err)}`));
    }
  }

  async function handleRefresh() {
    if (syncing) return;
    setSyncing(true);
    setStatusMessage(tr(activeLang, "Loading the latest list, RECENT.md and official extensions from GitHub...", "GitHub에서 최신 목록, RECENT.md 및 공식 확장을 불러오는 중..."));
    try {
      const payload = await refreshCatalog(false);
      fetchedPopCategories.current.clear();
      releaseLookupIds.current.clear();
      releaseLookupPaused.current = false;
      setAddons(payload.addons);
      void syncInstalledReleaseInfo(installedAddonsRef.current, true);
      if (payload.warnings?.length) {
        setStatusMessage(payload.warnings.join(" "));
      }
      setUpdatedAt(payload.updatedAt);
      const remainKo = payload.addons.filter(
        (a) => a.description && !a.descriptionKo
      ).length;
      // Same rule as startup: only translate into Korean when Korean is the app language.
      if (settingsRef.current.language === "ko" && remainKo > 0) {
        setStatusMessage(
          tr(activeLang, `Refreshed (${payload.count} add-ons). Translating ${remainKo} into Korean, including official extensions...`, `새로고침 완료(총 ${payload.count}개), 공식 확장 포함 ${remainKo}개 한국어 번역 중...`)
        );
        void translateMissingAddons()
          .then((translated) => {
            if (translated) {
              setAddons(translated.addons);
              setUpdatedAt(translated.updatedAt);
              setStatusMessage(
                payload.warnings?.length
                  ? payload.warnings.join(" ")
                  : tr(activeLang, `Korean translation done for ${translated.addons.length} add-ons`, `총 ${translated.addons.length}개 애드온 한국어 번역 완료`)
              );
            }
          })
          .catch((err) => {
            setStatusMessage(
              tr(activeLang, `Korean translation failed: ${String(err)}`, `한국어 번역 실패: ${String(err)}`)
            );
          });
      } else {
        setStatusMessage(
          payload.warnings?.length
            ? payload.warnings.join(" ")
            : tr(activeLang, `Refreshed: ${payload.count} add-ons`, `새로고침 완료: 총 ${payload.count}개 애드온`)
        );
      }
    } catch (err) {
      setStatusMessage(tr(activeLang, `Refresh failed: ${String(err)}`, `새로고침 실패: ${String(err)}`));
    } finally {
      setSyncing(false);
    }
  }

  async function handleResolveRelease(addon: Addon) {
    setBusyMessage(tr(activeLang, "Checking the latest GitHub release...", "GitHub 최신 릴리즈 조회 중..."));
    setDetailStatus("");
    try {
      const info = await resolveAddonDownload(addon);
      setAddons((prev) =>
        prev.map((item) =>
          item.id === addon.id ? { ...item, downloadInfo: info } : item
        )
      );
      if (addon.id.startsWith("custom-")) {
        const cur = settingsRef.current;
        await persistSettings({
          ...cur,
          customAddons: (cur.customAddons ?? []).map((item) =>
            item.id === addon.id ? { ...item, downloadInfo: info } : item
          ),
        });
      }
      setDetailStatus(info.note);
    } catch (err) {
      setDetailStatus(tr(activeLang, `Failed to check releases: ${String(err)}`, `릴리즈 조회 실패: ${String(err)}`));
    } finally {
      setBusyMessage(null);
    }
  }

  async function handleCheckCompatibility(addon: Addon) {
    setBusyMessage(tr(activeLang, "Checking Blender version compatibility...", "블렌더 버전 호환성 확인 중..."));
    setDetailStatus("");
    try {
      const info = await checkAddonCompatibility(addon);
      setAddons((prev) =>
        prev.map((item) =>
          item.id === addon.id ? { ...item, compatibility: info } : item
        )
      );
      setDetailStatus(info.summary);
    } catch (err) {
      setDetailStatus(tr(activeLang, `Compatibility check failed: ${String(err)}`, `호환성 확인 실패: ${String(err)}`));
    } finally {
      setBusyMessage(null);
    }
  }

  async function handleDownloadOrInstall(addon: Addon, autoInstall: boolean) {
    if (autoInstall && !(await blenderClosedOrWarn())) {
      return;
    }
    if (batchInstalling || updatingAll || busyMessage !== null) {
      setDetailStatus(tr(activeLang, "Try again after the current install or update finishes.", "다른 설치/업데이트 작업이 끝난 뒤 다시 시도해 주세요."));
      return;
    }
    if (autoInstall && !activeBlender) {
      setDetailStatus(
        tr(activeLang, "No Blender version is set to install into. Add a path under Settings on the left.", "설치할 블렌더 버전이 설정되지 않았습니다. 왼쪽 '설정'에서 경로를 추가해 주세요.")
      );
      return;
    }
    const minVersion = addon.compatibility?.minBlenderVersion;
    if (
      autoInstall &&
      activeBlender &&
      minVersion &&
      compareVersions(activeBlender.version, minVersion) < 0
    ) {
      setDetailStatus(
        tr(
          activeLang,
          `This add-on requires Blender ${minVersion}. The selected Blender is ${activeBlender.version}.`,
          `이 애드온은 Blender ${minVersion} 이상이 필요합니다. 선택한 Blender는 ${activeBlender.version}입니다.`
        )
      );
      return;
    }

    const wasInstalled = findInstalledAddon(addon, installedAddons) !== null;
    const qId = `single-${Date.now()}`;
    setTaskQueue([
      {
        id: qId,
        addonId: addon.id,
        name: addon.name,
        status: "downloading",
      },
    ]);
    setBusyMessage(
      autoInstall ? tr(activeLang, "Downloading the ZIP and installing into Blender...", "ZIP 다운로드 및 블렌더 설치 중...") : tr(activeLang, "Downloading ZIP...", "ZIP 다운로드 중...")
    );
    setDetailStatus("");
    setProgress(null);

    try {
      const [zipPath, result] = await downloadAndInstallAddon(
        addon,
        activeBlender,
        autoInstall
      );
      if (!result) {
        const msg = tr(activeLang, `ZIP downloaded: ${zipPath}`, `ZIP 다운로드 완료: ${zipPath}`);
        setDetailStatus(msg);
        setStatusMessage(msg);
        setTaskQueue((prev) =>
          prev.map((it) =>
            it.id === qId ? { ...it, status: "done", message: tr(activeLang, "ZIP saved", "ZIP 저장 완료") } : it
          )
        );
      } else {
        setDetailStatus(result.message);
        setStatusMessage(result.message);
        setTaskQueue((prev) =>
          prev.map((it) =>
            it.id === qId
              ? {
                  ...it,
                  status: result.success ? "done" : "error",
                  message: result.success ? tr(activeLang, "Installed", "설치 완료") : result.message,
                }
              : it
          )
        );
        if (result.success) {
          await recordHistory(
            wasInstalled ? "update" : "install",
            addon.name,
            result.message,
            addon.id
          );
          await refreshInstalledList(activeBlender);
        }
      }
    } catch (err) {
      const msg = tr(activeLang, `Task failed: ${String(err)}`, `작업 실패: ${String(err)}`);
      setDetailStatus(msg);
      setStatusMessage(msg);
      setTaskQueue((prev) =>
        prev.map((it) =>
          it.id === qId ? { ...it, status: "error", message: String(err) } : it
        )
      );
    } finally {
      setBusyMessage(null);
      setProgress(null);
    }
  }

  async function handleAddManualBlender(path: string): Promise<string | null> {
    const inst = await inspectBlenderPath(path);
    if (!inst) {
      return tr(activeLang, "Couldn't read a Blender version from that path. Check the executable path.", "선택한 경로에서 블렌더 버전을 확인할 수 없습니다. 실행 파일 경로를 확인해 주세요.");
    }
    const cur = settingsRef.current;
    if (cur.manualBlenders.some((b) => b.executablePath === inst.executablePath)) {
      return tr(activeLang, "This Blender path is already added.", "이미 등록된 블렌더 경로입니다.");
    }
    await persistSettings({
      ...cur,
      manualBlenders: [...cur.manualBlenders, inst],
      selectedBlenderPath: inst.executablePath,
    });
    return null;
  }

  async function handleRemoveManualBlender(path: string) {
    const cur = settingsRef.current;
    await persistSettings({
      ...cur,
      manualBlenders: cur.manualBlenders.filter((b) => b.executablePath !== path),
    });
  }

  async function handleMigrateAddons(
    source: BlenderInstallation,
    target: BlenderInstallation
  ): Promise<string> {
    if (!(await blenderClosedOrWarn())) {
      return tr(activeLang, "Blender is running. Close Blender, then try again.", "블렌더가 실행 중입니다. 블렌더를 종료한 뒤 다시 시도해 주세요.");
    }
    try {
      const res = await migrateAddonsBetweenBlenders(source, target);
      setStatusMessage(res.message);
      await recordHistory(
        "migrate",
        `Blender ${source.version} → ${target.version}`,
        res.message
      );
      if (activeBlender?.executablePath === target.executablePath) {
        await refreshInstalledList(activeBlender);
      }
      return res.message;
    } catch (err) {
      const msg = tr(activeLang, `Migration failed: ${String(err)}`, `마이그레이션 실패: ${String(err)}`);
      setStatusMessage(msg);
      return msg;
    }
  }

  async function handleOpenFolder(path: string) {
    try {
      const msg = await openAddonFolder(path);
      setStatusMessage(msg);
    } catch (err) {
      setStatusMessage(tr(activeLang, `Failed to open folder: ${String(err)}`, `폴더 열기 실패: ${String(err)}`));
    }
  }


  async function handleSelectLanguage(lang: string) {
    const cur = settingsRef.current;
    await persistSettings({
      ...cur,
      language: lang,
      preferKorean: lang === "ko",
    });
    if (lang === "en") {
      setActiveLangPack({});
      setStatusMessage("Language switched to English.");
      return;
    }
    const existing = await loadLanguagePack(lang);
    setActiveLangPack(existing);
    if (Object.keys(existing).length === 0) {
      void handleDownloadLanguagePack(lang);
    } else {
      setStatusMessage(tr(activeLang, `Applied language pack (${lang}).`, `언어팩(${lang})을 적용했습니다.`));
    }
  }

  async function handleDownloadLanguagePack(lang: string) {
    if (lang === "en") return;
    setStatusMessage(tr(activeLang, `Downloading language pack (${lang})...`, `언어팩(${lang}) 다운로드 중...`));
    try {
      const pack = await downloadLanguagePack(lang);
      if (settingsRef.current.language === lang) {
        setActiveLangPack(pack);
      }
      const packs = await listLanguagePacks();
      setLanguagePacks(packs);
      setStatusMessage(tr(activeLang, `Downloaded language pack (${lang}): ${Object.keys(pack).length} entries`, `언어팩(${lang}) 다운로드 완료 (${Object.keys(pack).length}개)`));
    } catch (err) {
      setStatusMessage(tr(activeLang, `Language pack download failed: ${String(err)}`, `언어팩 다운로드 실패: ${String(err)}`));
    }
  }

  async function handleDeleteLanguagePack(lang: string) {
    await deleteLanguagePack(lang);
    if (settingsRef.current.language === lang) {
      setActiveLangPack({});
    }
    const packs = await listLanguagePacks();
    setLanguagePacks(packs);
    setStatusMessage(tr(activeLang, `Deleted language pack (${lang}).`, `언어팩(${lang})을 삭제했습니다.`));
  }

  async function handleLaunchBlender() {
    if (!activeBlender) {
      setStatusMessage(tr(activeLang, "No Blender found to launch. Add a path in Settings.", "실행할 블렌더가 감지되지 않았습니다. 설정에서 경로를 추가해 주세요."));
      return;
    }
    try {
      const msg = await launchBlender(activeBlender);
      setStatusMessage(msg);
    } catch (err) {
      setStatusMessage(tr(activeLang, `Blender launch error: ${String(err)}`, `블렌더 실행 오류: ${String(err)}`));
    }
  }

  async function handleRedetectBlenders() {
    const detected = await detectBlenders();
    setDetectedBlenders(detected);
  }

  const sectionHeading = useMemo(() => {
    if (railTab === "favorites") {
      return selectedCollection ? tr(activeLang, `Collection: ${selectedCollection}`, `컬렉션: ${selectedCollection}`) : tr(activeLang, "Favorite add-ons", "즐겨찾기 애드온");
    }
    if (railTab === "recent") return tr(activeLang, "Recently added add-ons", "최근 추가된 애드온");
    if (selectedCategory === ALL_CATEGORIES_KEY) {
      if (railTab === "addons") return tr(activeLang, "All Blender add-ons", "블렌더 애드온 전체");
      if (railTab === "ai") return tr(activeLang, "All AI & MCP tools", "AI & MCP 도구 전체");
      return tr(activeLang, "Browse popular add-ons", "인기 애드온 둘러보기");
    }
    return formatCategoryLabel(selectedCategory);
  }, [railTab, selectedCategory, selectedCollection]);

  return (
    <div className={`app-shell${homeRevealing ? " home-reveal" : ""}`}>
      <TopBar
        ref={searchInputRef}
        language={activeLang}
        query={query}
        onQueryChange={setQuery}
        theme={activeTheme}
        onToggleTheme={() =>
          void persistSettings({
            ...settingsRef.current,
            theme: activeTheme === "dark" ? "light" : "dark",
          })
        }
        syncing={syncing}
        onRefresh={handleRefresh}
      />

      <div className="workspace">
        <NavRail
          language={activeLang}
          activeTab={railTab}
          onSelectTab={(tab) => {
            setRailTab(tab);
            setSelectedCategory(ALL_CATEGORIES_KEY);
            setSelectedCollection(null);
            if (tab === "recent") {
              const allRecentIds = allAddons
                .filter((a) => a.isRecent)
                .map((a) => a.id);
              if (allRecentIds.length > 0) {
                const cur = settingsRef.current;
                const merged = Array.from(
                  new Set([...(cur.seenRecentIds ?? []), ...allRecentIds])
                );
                if (merged.length !== (cur.seenRecentIds ?? []).length) {
                  void persistSettings({ ...cur, seenRecentIds: merged });
                }
              }
            }
          }}
          favoritesCount={favoriteIds.size}
          recentCount={unseenRecentCount}
          updateCount={addonUpdates.length}
          blenderCount={combinedBlenders.length}
          hasGithubToken={Boolean(settings.hasGithubToken)}
          hasActiveBlender={activeBlender !== null}
          batchInstalling={batchInstalling}
          onOpenInstalled={() => {
            setInstalledOpen(true);
            void refreshInstalledList(activeBlender);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onLaunchBlender={() => void handleLaunchBlender()}
          onBatchInstallFavorites={() => void handleBatchInstallFavorites()}
        />

        <main className="store-main">
          <div className="category-bar-wrap">
            <button
              type="button"
              className="cat-scroll-btn"
              title={tr(activeLang, "Scroll categories left", "카테고리 왼쪽으로 스크롤")}
              onClick={() =>
                catBarRef.current?.scrollBy({ left: -240, behavior: "smooth" })
              }
            >
              <ChevronLeft size={15} strokeWidth={2} />
            </button>
            <div className="category-pill-bar" ref={catBarRef}>
              {categories.map(({ category, count }) => {
                const isAll = category === ALL_CATEGORIES_KEY;
                const label = isAll
                  ? ui.allCategory
                  : formatCategoryLabel(category, activeLang);
                const active = selectedCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    className={`cat-pill ${active ? "active" : ""}`}
                    onClick={() => setSelectedCategory(category)}
                    title={formatCategoryLabel(category, activeLang)}
                  >
                    <CategoryIcon category={category} size={14} strokeWidth={1.8} filled={active} />
                    <span>{label}</span>
                    <span className="cat-pill-count">{count}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="cat-scroll-btn"
              title={tr(activeLang, "Scroll categories right", "카테고리 오른쪽으로 스크롤")}
              onClick={() =>
                catBarRef.current?.scrollBy({ left: 240, behavior: "smooth" })
              }
            >
              <ChevronRight size={15} strokeWidth={2} />
            </button>
          </div>

          <div className="store-scroll">
            <div key={railTab} className="tab-transition-pane">
            {railTab === "favorites" && (
              <div className="fav-preset-banner">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={
                    batchInstalling ||
                    (selectedCollection
                      ? (settings.collections?.[selectedCollection]?.length ?? 0) === 0
                      : favoriteIds.size === 0)
                  }
                  onClick={() => void handleBatchInstallFavorites(selectedCollection)}
                >
                  {batchInstalling
                    ? `${ui.navInstalling}...`
                    : selectedCollection
                      ? `${selectedCollection} (${settings.collections?.[selectedCollection]?.length ?? 0})`
                      : `${ui.batchInstallFavs} (${favoriteIds.size})`}
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={favoriteIds.size === 0 && collectionNames.length === 0}
                  onClick={handleExportPreset}
                >
                  {ui.exportPreset}
                </button>
                <label className="btn btn-sm preset-import-label">
                  {ui.importPreset}
                  <input
                    type="file"
                    accept="application/json,.json"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        void handleImportPreset(file);
                        e.target.value = "";
                      }
                    }}
                  />
                </label>

                {collectionNames.length > 0 && (
                  <div className="collection-filter-row">
                    <button
                      type="button"
                      className={`filter-chip ${selectedCollection === null ? "active" : ""}`}
                      onClick={() => setSelectedCollection(null)}
                    >
                      {ui.allFavorites} ({favoriteIds.size})
                    </button>
                    {collectionNames.map((col) => {
                      const cnt = settings.collections?.[col]?.length ?? 0;
                      const active = selectedCollection === col;
                      return (
                        <span
                          key={col}
                          className={`filter-chip col-filter-chip ${active ? "active" : ""}`}
                        >
                          <button
                            type="button"
                            className="col-filter-btn"
                            onClick={() =>
                              setSelectedCollection(active ? null : col)
                            }
                          >
                            {col} ({cnt})
                          </button>
                          <button
                            type="button"
                            className="col-filter-del"
                            title={tr(activeLang, `Delete collection '${col}'`, `'${col}' 컬렉션 삭제`)}
                            onClick={() => void handleDeleteCollection(col)}
                          >
                            <X size={11} strokeWidth={2.2} />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {showShowcase ? (
              <StoreShowcasePanels
                language={activeLang}
                activeLangPack={activeLangPack}
                addons={allAddons}
                installedAddons={installedAddons}
                selectedAddonId={selectedAddonId}
                loadingPopularity={loadingTop5}
                onSelect={handleSelectAddon}
                onOpenAllPopular={() => {
                  setRailTab("addons");
                  setSortMode("popular");
                }}
                onOpenFreePopular={() => {
                  setRailTab("addons");
                  setPriceFilter("free");
                  setSortMode("popular");
                }}
                onOpenAiTab={() => {
                  setRailTab("ai");
                  setSortMode("popular");
                }}
                onOpenRecentTab={() => {
                  setRailTab("recent");
                  setSortMode("recent");
                }}
              />
            ) : (
              <>
                <div className="store-summary">
                  <div>
                    <span className="summary-title">{sectionHeading}</span>
                    <span className="summary-sub">
                      {filteredAddons.length}{ui.itemsUnit}
                      {loadingTop5 ? tr(activeLang, ", loading popularity data...", ", 인기 지표 불러오는 중...") : ""}
                    </span>
                  </div>
                  <div className="summary-controls">
                    <button
                      type="button"
                      className={`filter-chip ${priceFilter === "free" ? "active" : ""}`}
                      onClick={() =>
                        setPriceFilter(priceFilter === "free" ? "all" : "free")
                      }
                    >
                      {ui.freeOnly}
                    </button>
                    <button
                      type="button"
                      className={`filter-chip ${priceFilter === "paid" ? "active" : ""}`}
                      onClick={() =>
                        setPriceFilter(priceFilter === "paid" ? "all" : "paid")
                      }
                    >
                      {ui.paidOnly}
                    </button>
                    <button
                      type="button"
                      className={`filter-chip ${sourceFilter === "github" ? "active" : ""}`}
                      onClick={() =>
                        setSourceFilter(sourceFilter === "github" ? "all" : "github")
                      }
                    >
                      {ui.githubOnly}
                    </button>
                    <button
                      type="button"
                      className={`filter-chip ${sourceFilter === "extensions" ? "active" : ""}`}
                      onClick={() =>
                        setSourceFilter(
                          sourceFilter === "extensions" ? "all" : "extensions"
                        )
                      }
                    >
                      {ui.officialOnly}
                    </button>
                    <select
                      className="sort-select"
                      value={sortMode}
                      onChange={(e) => setSortMode(e.target.value as SortMode)}
                    >
                      <option value="popular">{ui.sortPopular}</option>
                      <option value="recent">{ui.sortRecent}</option>
                      <option value="name">{ui.sortName}</option>
                      <option value="default">{ui.sortDefault}</option>
                    </select>
                    <div className="summary-view-btns" role="group" aria-label={tr(activeLang, "View mode", "보기 방식")}>
                      <button
                        type="button"
                        className={`top-tool-btn ${viewMode === "grid" ? "active" : ""}`}
                        onClick={() => setViewMode("grid")}
                        title={ui.gridView}
                        aria-label={tr(activeLang, "Grid view", "그리드 보기")}
                      >
                        <LayoutGrid
                          size={14}
                          strokeWidth={1.9}
                          fill={viewMode === "grid" ? "currentColor" : "none"}
                        />
                      </button>
                      <button
                        type="button"
                        className={`top-tool-btn ${viewMode === "list" ? "active" : ""}`}
                        onClick={() => setViewMode("list")}
                        title={ui.listView}
                        aria-label={tr(activeLang, "List view", "목록 보기")}
                      >
                        <List size={14} strokeWidth={viewMode === "list" ? 2.2 : 1.9} />
                      </button>
                    </div>
                    {updatedAt && (
                      <span className="summary-date">
                        {updatedAt.slice(0, 10)}
                      </span>
                    )}
                  </div>
                </div>

                {syncing && allAddons.length === 0 ? (
                  <div className="store-tile-grid" aria-busy="true">
                    {Array.from({ length: 8 }).map((_, idx) => (
                      <div key={idx} className="store-tile store-tile-skeleton">
                        <div className="skel-hero" />
                        <div className="skel-body">
                          <div className="skel-line skel-title" />
                          <div className="skel-line skel-desc" />
                          <div className="skel-line skel-desc short" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : filteredAddons.length === 0 ? (
                  <div className="empty-state">{ui.emptyFiltered}</div>
                ) : (
                  <div
                    className={
                      viewMode === "grid" ? "store-tile-grid" : "card-list"
                    }
                  >
                    {filteredAddons.slice(0, visibleLimit).map((addon) => {
                      const matched = findInstalledAddon(addon, installedAddons);
                      return (
                        <AddonCard
                          key={addon.id}
                          addon={addon}
                          viewMode={viewMode}
                          rankNumber={topRankMap.get(addon.id)}
                          selected={addon.id === selectedAddonId}
                          isFavorite={favoriteIds.has(addon.id)}
                          isInstalled={matched !== null}
                          hasUpdate={hasAvailableUpdate(addon, matched)}
                          language={activeLang}
                          activeBlenderVersion={activeBlender?.version ?? null}
                          preferKorean={activeLang === "ko"}
                          translatedDesc={settings.language !== "en" ? activeLangPack[addon.id] ?? null : null}
                          hasNote={Boolean(settings.addonNotes?.[addon.id]?.trim())}
                          collectionNames={addonCollectionsMap.get(addon.id)}
                          onToggleFavorite={(id) => void handleToggleFavorite(id)}
                          onSelect={handleSelectAddon}
                        />
                      );
                    })}
                  </div>
                )}
                {filteredAddons.length > visibleLimit && (
                  <div className="load-more-wrap">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => setVisibleLimit((n) => n + 60)}
                    >
                      {tr(activeLang, "Load more", "더 보기")} ({visibleLimit} / {filteredAddons.length}{ui.itemsUnit})
                    </button>
                  </div>
                )}
              </>
            )}
            </div>
          </div>
        </main>

        <div className={`detail-drawer-wrap ${selectedAddon ? "has-selection" : ""}`}>
          {selectedAddon && (
            <div
              className="detail-drawer-backdrop"
              onClick={() => setSelectedAddonId(null)}
            />
          )}
          <DetailPanel
            addon={selectedAddon}
            isFavorite={selectedAddon ? favoriteIds.has(selectedAddon.id) : false}
            isInstalled={selectedInstalled !== null}
            hasUpdate={
              selectedAddon
                ? hasAvailableUpdate(selectedAddon, selectedInstalled)
                : false
            }
            installedVersion={selectedInstalled?.version ?? null}
            preferKorean={settings.language === "ko"}
            translatedDesc={selectedAddon && settings.language !== "en" ? activeLangPack[selectedAddon.id] ?? null : null}
            installedPath={selectedInstalled?.installPath ?? null}
            installedModule={selectedInstalled?.module ?? null}
            installedEnabled={selectedInstalled?.enabled ?? false}
            onToggleInstalled={async (mod, enable) => {
              if (!activeBlender) return;
              if (batchInstalling || updatingAll || busyMessage !== null) {
                setDetailStatus(tr(activeLang, "Another install or update is already running.", "이미 다른 설치 또는 업데이트 작업이 진행 중입니다."));
                return;
              }
              if (!(await blenderClosedOrWarn())) return;
              try {
                const msg = await toggleInstalledAddon(activeBlender, mod, enable);
                setStatusMessage(msg);
                setDetailStatus(msg);
                await refreshInstalledList(activeBlender);
              } catch (err) {
                const msg = tr(activeLang, `Could not change the add-on: ${String(err)}`, `애드온 상태를 바꾸지 못했습니다: ${String(err)}`);
                setStatusMessage(msg);
                setDetailStatus(msg);
              }
            }}
            onRemoveInstalled={async (mod) => {
              if (!activeBlender) return;
              if (batchInstalling || updatingAll || busyMessage !== null) {
                setDetailStatus(tr(activeLang, "Another install or update is already running.", "이미 다른 설치 또는 업데이트 작업이 진행 중입니다."));
                return;
              }
              if (!(await blenderClosedOrWarn())) return;
              try {
                const msg = await removeInstalledAddon(activeBlender, mod);
                setStatusMessage(msg);
                setDetailStatus(msg);
                await recordHistory("remove", mod, msg);
                await refreshInstalledList(activeBlender);
              } catch (err) {
                const msg = tr(activeLang, `Could not remove the add-on: ${String(err)}`, `애드온을 삭제하지 못했습니다: ${String(err)}`);
                setStatusMessage(msg);
                setDetailStatus(msg);
              }
            }}
            previewImages={selectedAddon ? previewCache[selectedAddon.id] ?? [] : []}
            loadingPreviews={
              selectedAddon ? loadingPreviewsFor === selectedAddon.id : false
            }
            releaseNotes={
              selectedAddon ? releaseNotesCache[selectedAddon.id] ?? null : null
            }
            loadingReleaseNotes={
              selectedAddon ? loadingReleaseNotesFor === selectedAddon.id : false
            }
            onFetchReleaseNotes={(item) => void handleFetchReleaseNotes(item)}
            onRemoveCustomAddon={(id) => void handleRemoveCustomAddon(id)}
            allCollectionNames={collectionNames}
            addonCollections={
              selectedAddon ? addonCollectionsMap.get(selectedAddon.id) ?? [] : []
            }
            addonNote={
              selectedAddon ? settings.addonNotes?.[selectedAddon.id] ?? "" : ""
            }
            onAddToCollection={(id, col) => void handleAddToCollection(id, col)}
            onRemoveFromCollection={(id, col) =>
              void handleRemoveFromCollection(id, col)
            }
            onSaveNote={(id, note) => void handleSaveNote(id, note)}
            onOpenInstalledFolder={(path) => void handleOpenFolder(path)}
            blenders={combinedBlenders}
            selectedBlenderPath={activeBlenderPath}
            onSelectBlenderPath={(path) =>
              persistSettings({ ...settingsRef.current, selectedBlenderPath: path })
            }
            onToggleFavorite={(id) => void handleToggleFavorite(id)}
            busyMessage={busyMessage}
            progress={progress}
            statusMessage={detailStatus}
            onResolveRelease={handleResolveRelease}
            onCheckCompatibility={handleCheckCompatibility}
            onDownloadOrInstall={handleDownloadOrInstall}
            onOpenExternal={(url) => void openExternalUrl(url)}
            onLaunchBlender={() => void handleLaunchBlender()}
            onClose={() => setSelectedAddonId(null)}
          />
        </div>
      </div>

      <TaskQueueBar language={activeLang} items={taskQueue} onClear={() => setTaskQueue([])} />
      <footer className="status-bar">{statusMessage}</footer>

      {dragHover && (
        <div className="drop-overlay">
          <div className="drop-overlay-box">
            <div className="drop-overlay-icon">ZIP</div>
            <h3>{tr(activeLang, "Drop .zip add-on files here", ".zip 애드온 파일을 여기에 놓으세요")}</h3>
            <p>
              {activeBlender
                ? tr(activeLang, `It will be installed and enabled in Blender ${activeBlender.version} automatically.`, `Blender ${activeBlender.version}에 자동으로 설치 및 활성화됩니다.`)
                : tr(activeLang, "Add a Blender path in Settings first.", "먼저 환경 설정에서 블렌더 경로를 등록해 주세요.")}
            </p>
          </div>
        </div>
      )}

      <BlenderSettingsModal
        open={settingsOpen}
        activeBlender={activeBlender}
        detected={detectedBlenders}
        manual={settings.manualBlenders}
        githubToken={settings.hasGithubToken ? "saved" : ""}
        githubTokenUnreadable={Boolean(settings.githubTokenUnreadable)}
        customAddons={settings.customAddons ?? []}
        language={settings.language || "en"}
        languagePacks={languagePacks}
        langPackProgress={langPackProgress}
        onSelectLanguage={handleSelectLanguage}
        onDownloadLanguagePack={handleDownloadLanguagePack}
        onDeleteLanguagePack={handleDeleteLanguagePack}
        releaseRepo={settings.releaseRepo ?? ""}
        appUpdateInfo={appUpdateBanner}
        onDismissAppUpdate={() => setAppUpdateBanner(null)}
        onCheckAppUpdate={checkAppUpdate}
        onOpenExternal={(url) => void openExternalUrl(url)}
        onSaveGithubToken={async (token) => {
          if (!settingsLoaded.current) {
            throw new Error(
              tr(
                activeLang,
                "Settings are still loading. Try again in a moment.",
                "설정을 아직 불러오는 중입니다. 잠시 후 다시 시도해 주세요."
              )
            );
          }
          await updateSettings({
            ...settingsRef.current,
            githubToken: token,
            hasGithubToken: token.trim() ? true : false,
          });
          const loaded = await getSettings();
          settingsRef.current = loaded;
          setSettings(loaded);
          fetchedPopCategories.current.clear();
        }}
        onAddManualPath={handleAddManualBlender}
        onRemoveManualPath={(path) => void handleRemoveManualBlender(path)}
        onInstallLocalZipPath={handleInstallLocalZipPath}
        onMigrateAddons={handleMigrateAddons}
        onAddCustomGithubAddon={handleAddCustomGithubAddon}
        onRemoveCustomAddon={handleRemoveCustomAddon}
        onBackupBlender={handleBackupBlender}
        onRestoreBlender={handleRestoreBlender}
        onChangeDownloadDir={handleChangeDownloadDir}
        onClearDownloadCache={handleClearDownloadCache}
        onOpenFolder={handleOpenFolder}
        onRedetect={() => void handleRedetectBlenders()}
        onClose={() => setSettingsOpen(false)}
      />

      <InstalledAddonsModal
        language={activeLang}
        open={installedOpen}
        blender={activeBlender}
        addons={installedAddons}
        loading={loadingInstalled}
        updates={addonUpdates}
        updatingAll={updatingAll}
        profiles={settings.addonProfiles ?? []}
        recentViewedAddons={recentViewedAddons}
        activityHistory={settings.activityHistory ?? []}
        onRefresh={() => void refreshInstalledList(activeBlender, true)}
        onUpdate={handleUpdateAddons}
        onOpenFolder={handleOpenFolder}
        onToggle={async (mod, enable) => {
          if (!activeBlender) return;
          if (!(await blenderClosedOrWarn())) return;
          const msg = await toggleInstalledAddon(activeBlender, mod, enable);
          setStatusMessage(msg);
          await refreshInstalledList(activeBlender);
        }}
        onRemove={async (mod) => {
          if (!activeBlender) return;
          if (!(await blenderClosedOrWarn())) return;
          const msg = await removeInstalledAddon(activeBlender, mod);
          setStatusMessage(msg);
          await recordHistory("remove", mod, msg);
          await refreshInstalledList(activeBlender);
        }}
        onSaveProfile={handleSaveProfile}
        onApplyProfile={handleApplyProfile}
        onDeleteProfile={handleDeleteProfile}
        onSelectAddonFromLibrary={handleSelectAddon}
        onClearHistory={async () => {
          await persistSettings({ ...settingsRef.current, activityHistory: [] });
          setStatusMessage(tr(activeLang, "Cleared all activity history.", "활동 기록을 모두 비웠습니다."));
        }}
        onClose={() => setInstalledOpen(false)}
      />
      <OnboardingModal
        open={onboardingOpen}
        initialLanguage={!settings.onboardingCompleted ? detectSystemLanguage() : (settings.language || "en")}
        languagePacks={languagePacks}
        blenders={combinedBlenders}
        selectedBlenderPath={activeBlenderPath}
        onAddManualPath={handleAddManualBlender}
        onComplete={async ({ language, selectedBlenderPath, downloadPack }) => {
          const cur = settingsRef.current;
          await persistSettings({
            ...cur,
            language,
            preferKorean: language === "ko",
            selectedBlenderPath: selectedBlenderPath ?? cur.selectedBlenderPath,
            onboardingCompleted: true,
          });
          setRailTab("home");
          setOnboardingOpen(false);
          setHomeRevealing(true);
          window.setTimeout(() => setHomeRevealing(false), 480);
          if (language !== "en") {
            const existing = await loadLanguagePack(language);
            setActiveLangPack(existing);
            if (downloadPack) {
              void handleDownloadLanguagePack(language);
            }
          } else {
            setActiveLangPack({});
          }
        }}
      />
    </div>
  );
}
