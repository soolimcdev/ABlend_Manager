export type AppLanguage = "en" | "ko" | "ja" | "zh-CN" | "es" | "de" | "fr";

export interface LanguageMeta {
  code: AppLanguage;
  name: string;
  nativeName: string;
  packHint: string;
}

export const SUPPORTED_LANGUAGES: LanguageMeta[] = [
  { code: "en", name: "English", nativeName: "English", packHint: "Built-in" },
  { code: "ko", name: "Korean", nativeName: "한국어", packHint: "언어팩 다운로드" },
  { code: "ja", name: "Japanese", nativeName: "日本語", packHint: "言語パック" },
  { code: "zh-CN", name: "Chinese", nativeName: "简体中文", packHint: "语言包" },
  { code: "es", name: "Spanish", nativeName: "Español", packHint: "Paquete de idioma" },
  { code: "de", name: "German", nativeName: "Deutsch", packHint: "Sprachpaket" },
  { code: "fr", name: "French", nativeName: "Français", packHint: "Pack de langue" },
];

export interface UiStrings {
  welcomeTitle: string;
  welcomeSub: string;
  stepLang: string;
  stepBlender: string;
  browse: string;
  add: string;
  checking: string;
  noBlender: string;
  getStarted: string;
  getStartedWithPack: string;
  packDownloadNote: string;
  langPackSectionTitle: string;
  installedBadge: string;
  notInstalledBadge: string;
  downloadPack: string;
  downloadingPack: string;
  activeLang: string;
  deletePack: string;
  builtIn: string;
  // Navigation & TopBar
  navHome: string;
  navAddons: string;
  navAi: string;
  navFavorites: string;
  navRecent: string;
  navLaunch: string;
  navLibrary: string;
  navSettings: string;
  navBatchInstall: string;
  navInstalling: string;
  searchPlaceholder: string;
  refreshTooltip: string;
  syncingTooltip: string;
  lightMode: string;
  darkMode: string;
  minimize: string;
  maximize: string;
  close: string;
  // Showcase & Store
  topStarred: string;
  freePopular: string;
  aiPopular: string;
  recentAdded: string;
  byGithubStars: string;
  loadingStars: string;
  freeOneClick: string;
  allCategory: string;
  freeOnly: string;
  paidOnly: string;
  githubOnly: string;
  officialOnly: string;
  sortPopular: string;
  sortRecent: string;
  sortName: string;
  sortDefault: string;
  gridView: string;
  listView: string;
  emptyFiltered: string;
  itemsUnit: string;
  // Cards & Badges
  installed: string;
  update: string;
  updateAvailable: string;
  free: string;
  paid: string;
  addFavorite: string;
  removeFavorite: string;
  hasNote: string;
  addedDate: string;
  // Banners & Presets
  batchInstallFavs: string;
  exportPreset: string;
  importPreset: string;
  allFavorites: string;
  // Task Queue
  tqInstalling: string;
  tqDownloading: string;
  tqDone: string;
  tqFailed: string;
  tqQueued: string;
  // Settings footer
  settingsTitle: string;
  redetectBlender: string;
}

const EN_STRINGS: UiStrings = {
  welcomeTitle: "Welcome to ABlend Manager",
  welcomeSub: "Set your Blender path and language.",
  stepLang: "2. Language & Language Pack",
  stepBlender: "1. Blender Path",
  browse: "Browse",
  add: "Add",
  checking: "Checking...",
  noBlender: "No Blender installation was auto-detected. Browse for blender.exe below.",
  getStarted: "Get Started",
  getStartedWithPack: "Download Language Pack & Start",
  packDownloadNote: "Non-English add-on descriptions are downloaded as a language pack in the background.",
  langPackSectionTitle: "Language & Language Packs",
  installedBadge: "Installed",
  notInstalledBadge: "Not installed",
  downloadPack: "Download Pack",
  downloadingPack: "Downloading...",
  activeLang: "Active",
  deletePack: "Remove",
  builtIn: "Built-in",
  navHome: "Home",
  navAddons: "Add-ons",
  navAi: "AI & MCP",
  navFavorites: "Favorites",
  navRecent: "New",
  navLaunch: "Launch",
  navLibrary: "Library",
  navSettings: "Settings",
  navBatchInstall: "Install All",
  navInstalling: "Installing",
  searchPlaceholder: "Search add-ons, descriptions, categories... (Ctrl+K)",
  refreshTooltip: "Refresh catalog from GitHub & Blender Extensions",
  syncingTooltip: "Syncing...",
  lightMode: "Switch to Light Mode",
  darkMode: "Switch to Dark Mode",
  minimize: "Minimize",
  maximize: "Maximize / Restore",
  close: "Close",
  topStarred: "Top 6 Most Starred",
  freePopular: "Popular Free Add-ons",
  aiPopular: "Popular AI & MCP Tools",
  recentAdded: "Recently Added",
  byGithubStars: "By GitHub Stars",
  loadingStars: "Loading stars...",
  freeOneClick: "Free, 1-Click Install",
  allCategory: "All",
  freeOnly: "Free",
  paidOnly: "Paid",
  githubOnly: "GitHub",
  officialOnly: "Extensions",
  sortPopular: "Popular (★ Stars)",
  sortRecent: "Newest (NEW)",
  sortName: "Name (A-Z)",
  sortDefault: "Default",
  gridView: "Grid View",
  listView: "List View",
  emptyFiltered: "No add-ons match your current filters.",
  itemsUnit: " items",
  installed: "Installed",
  update: "Update",
  updateAvailable: "Update Available",
  free: "Free",
  paid: "Paid",
  addFavorite: "Add to Favorites",
  removeFavorite: "Remove from Favorites",
  hasNote: "Has personal note",
  addedDate: "Added",
  batchInstallFavs: "Batch Install Favorites",
  exportPreset: "Export Preset",
  importPreset: "Import",
  allFavorites: "All Favorites",
  tqInstalling: "Installing in Blender...",
  tqDownloading: "Downloading",
  tqDone: "Done",
  tqFailed: "Failed",
  tqQueued: "Queued",
  settingsTitle: "Settings",
  redetectBlender: "Re-detect Blender",
};

const KO_STRINGS: UiStrings = {
  welcomeTitle: "ABlend Manager에 오신 것을 환영합니다",
  welcomeSub: "블렌더 경로와 언어를 설정해주세요.",
  stepLang: "2. 언어 및 언어팩 선택",
  stepBlender: "1. 블렌더 경로",
  browse: "찾아보기",
  add: "추가",
  checking: "확인 중...",
  noBlender: "자동 감지된 블렌더가 없습니다. 아래에서 blender.exe를 직접 선택해 주세요.",
  getStarted: "ABlend Manager 시작하기",
  getStartedWithPack: "한국어 언어팩 다운로드 및 시작",
  packDownloadNote: "영어 외 언어는 백그라운드에서 언어팩으로 자동 다운로드되어 저장됩니다.",
  langPackSectionTitle: "언어 및 언어팩 관리",
  installedBadge: "설치됨",
  notInstalledBadge: "미설치",
  downloadPack: "언어팩 받기",
  downloadingPack: "다운로드 중...",
  activeLang: "사용 중",
  deletePack: "삭제",
  builtIn: "기본 내장",
  navHome: "홈",
  navAddons: "애드온",
  navAi: "AI & MCP",
  navFavorites: "즐겨찾기",
  navRecent: "새 애드온",
  navLaunch: "실행",
  navLibrary: "라이브러리",
  navSettings: "설정",
  navBatchInstall: "일괄설치",
  navInstalling: "설치 중",
  searchPlaceholder: "애드온 이름, 설명, 카테고리 검색... (Ctrl+K)",
  refreshTooltip: "GitHub 및 공식 Extensions 최신 목록 새로고침",
  syncingTooltip: "동기화 중...",
  lightMode: "라이트 모드로 전환",
  darkMode: "다크 모드로 전환",
  minimize: "최소화",
  maximize: "최대화 / 이전 크기",
  close: "닫기",
  topStarred: "최다 스타 TOP 6",
  freePopular: "무료 인기 애드온",
  aiPopular: "AI & MCP 인기 도구",
  recentAdded: "최근 추가된 애드온",
  byGithubStars: "GitHub 스타순",
  loadingStars: "스타 집계 중...",
  freeOneClick: "무료, 바로 설치",
  allCategory: "전체",
  freeOnly: "무료만",
  paidOnly: "유료만",
  githubOnly: "GitHub만",
  officialOnly: "공식 확장만",
  sortPopular: "인기순 (★ 스타순)",
  sortRecent: "최신 추가순 (NEW)",
  sortName: "이름순 (A-Z)",
  sortDefault: "기본순",
  gridView: "그리드 보기",
  listView: "목록 보기",
  emptyFiltered: "조건에 맞는 애드온이 없습니다.",
  itemsUnit: "개",
  installed: "설치됨",
  update: "업데이트",
  updateAvailable: "업데이트 가능",
  free: "무료",
  paid: "유료",
  addFavorite: "즐겨찾기 추가",
  removeFavorite: "즐겨찾기 해제",
  hasNote: "개인 메모 있음",
  addedDate: "추가일",
  batchInstallFavs: "즐겨찾기 일괄 설치",
  exportPreset: "프리셋 저장",
  importPreset: "불러오기",
  allFavorites: "전체 즐겨찾기",
  tqInstalling: "블렌더 설치 중...",
  tqDownloading: "다운로드 중",
  tqDone: "완료",
  tqFailed: "실패",
  tqQueued: "대기 중",
  settingsTitle: "환경 설정",
  redetectBlender: "블렌더 다시 자동 감지",
};

const STRINGS: Record<AppLanguage, UiStrings> = {
  en: EN_STRINGS,
  ko: KO_STRINGS,
  ja: {
    ...EN_STRINGS,
    welcomeTitle: "ABlend Managerへようこそ",
    welcomeSub: "開始前にBlenderパスと表示言語を設定してください。",
    stepLang: "2. 言語と言語パック",
    stepBlender: "1. Blenderパス",
    browse: "参照",
    add: "追加",
    checking: "確認中...",
    noBlender: "Blenderが自動検出されませんでした。下からblender.exeを選択してください。",
    getStarted: "はじめる",
    getStartedWithPack: "日本語パックをダウンロードして開始",
    packDownloadNote: "英語以外の説明はバックグラウンドで言語パックとして保存されます。",
    langPackSectionTitle: "言語・言語パック管理",
    installedBadge: "インストール済",
    notInstalledBadge: "未インストール",
    downloadPack: "パック取得",
    downloadingPack: "取得中...",
    activeLang: "使用中",
    deletePack: "削除",
    builtIn: "標準内蔵",
    navHome: "ホーム",
    navAddons: "アドオン",
    navFavorites: "お気に入り",
    navRecent: "新着",
    navLaunch: "起動",
    navLibrary: "ライブラリ",
    navSettings: "設定",
    searchPlaceholder: "アドオン名・説明・カテゴリを検索... (Ctrl+K)",
    topStarred: "スター数 TOP 6",
    freePopular: "無料人気アドオン",
    aiPopular: "AI & MCP 人気ツール",
    recentAdded: "最近追加されたアドオン",
    allCategory: "すべて",
    freeOnly: "無料",
    paidOnly: "有料",
    officialOnly: "公式拡張",
    installed: "導入済",
    update: "更新",
    free: "無料",
    paid: "有料",
    settingsTitle: "設定",
    redetectBlender: "Blenderを再検出",
    close: "閉じる",
  },
  "zh-CN": {
    ...EN_STRINGS,
    welcomeTitle: "欢迎使用 ABlend Manager",
    welcomeSub: "开始前请设置 Blender 路径和显示语言。",
    stepLang: "2. 语言与语言包",
    stepBlender: "1. Blender 路径",
    browse: "浏览",
    add: "添加",
    checking: "检查中...",
    noBlender: "未自动检测到 Blender，请在下方手动选择 blender.exe。",
    getStarted: "开始使用",
    getStartedWithPack: "下载中文语言包并开始",
    packDownloadNote: "非英语插件简介将在后台下载为语言包并缓存。",
    langPackSectionTitle: "语言与语言包管理",
    installedBadge: "已安装",
    notInstalledBadge: "未安装",
    downloadPack: "下载语言包",
    downloadingPack: "下载中...",
    activeLang: "当前使用",
    deletePack: "删除",
    builtIn: "默认内置",
    navHome: "首页",
    navAddons: "插件",
    navFavorites: "收藏",
    navRecent: "最新",
    navLaunch: "启动",
    navLibrary: "插件库",
    navSettings: "设置",
    searchPlaceholder: "搜索插件名称、简介、分类... (Ctrl+K)",
    topStarred: "最多星标 TOP 6",
    freePopular: "免费热门插件",
    aiPopular: "AI & MCP 热门工具",
    recentAdded: "最近添加",
    allCategory: "全部",
    freeOnly: "免费",
    paidOnly: "付费",
    officialOnly: "官方扩展",
    installed: "已安装",
    update: "更新",
    free: "免费",
    paid: "付费",
    settingsTitle: "设置",
    redetectBlender: "重新检测 Blender",
    close: "关闭",
  },
  es: {
    ...EN_STRINGS,
    welcomeTitle: "Bienvenido a ABlend Manager",
    welcomeSub: "Configura la ruta de Blender y tu idioma para comenzar.",
    stepLang: "2. Idioma y paquete de idioma",
    stepBlender: "1. Ruta de Blender",
    browse: "Examinar",
    add: "Añadir",
    checking: "Comprobando...",
    noBlender: "No se detectó Blender automáticamente. Selecciona blender.exe abajo.",
    getStarted: "Comenzar",
    getStartedWithPack: "Descargar paquete y comenzar",
    packDownloadNote: "Las descripciones en otros idiomas se descargan en segundo plano como paquete de idioma.",
    langPackSectionTitle: "Idioma y paquetes de idioma",
    installedBadge: "Instalado",
    notInstalledBadge: "No instalado",
    downloadPack: "Descargar",
    downloadingPack: "Descargando...",
    activeLang: "Activo",
    deletePack: "Eliminar",
    builtIn: "Integrado",
    navHome: "Inicio",
    navFavorites: "Favoritos",
    navRecent: "Nuevos",
    navLaunch: "Abrir",
    navLibrary: "Biblioteca",
    navSettings: "Ajustes",
    allCategory: "Todo",
    freeOnly: "Gratis",
    paidOnly: "De pago",
    installed: "Instalado",
    free: "Gratis",
    paid: "De pago",
    settingsTitle: "Ajustes",
    close: "Cerrar",
  },
  de: {
    ...EN_STRINGS,
    welcomeTitle: "Willkommen bei ABlend Manager",
    welcomeSub: "Wähle deinen Blender-Pfad und die Sprache zum Starten.",
    stepLang: "2. Sprache & Sprachpaket",
    stepBlender: "1. Blender-Pfad",
    browse: "Durchsuchen",
    add: "Hinzufügen",
    checking: "Prüfen...",
    noBlender: "Kein Blender automatisch gefunden. Wähle unten blender.exe aus.",
    getStarted: "Starten",
    getStartedWithPack: "Sprachpaket laden & starten",
    packDownloadNote: "Übersetzungen werden im Hintergrund als Sprachpaket gespeichert.",
    langPackSectionTitle: "Sprache & Sprachpakete",
    installedBadge: "Installiert",
    notInstalledBadge: "Nicht installiert",
    downloadPack: "Laden",
    downloadingPack: "Lädt...",
    activeLang: "Aktiv",
    deletePack: "Entfernen",
    builtIn: "Standard",
    navHome: "Start",
    navFavorites: "Favoriten",
    navRecent: "Neu",
    navLaunch: "Starten",
    navLibrary: "Bibliothek",
    navSettings: "Einstellungen",
    allCategory: "Alle",
    freeOnly: "Kostenlos",
    paidOnly: "Kostenpflichtig",
    installed: "Installiert",
    free: "Kostenlos",
    paid: "Kostenpflichtig",
    settingsTitle: "Einstellungen",
    close: "Schließen",
  },
  fr: {
    ...EN_STRINGS,
    welcomeTitle: "Bienvenue dans ABlend Manager",
    welcomeSub: "Choisissez le chemin de Blender et votre langue pour commencer.",
    stepLang: "2. Langue et pack de langue",
    stepBlender: "1. Chemin de Blender",
    browse: "Parcourir",
    add: "Ajouter",
    checking: "Vérification...",
    noBlender: "Aucun Blender détecté automatiquement. Sélectionnez blender.exe ci-dessous.",
    getStarted: "Commencer",
    getStartedWithPack: "Télécharger le pack et commencer",
    packDownloadNote: "Les traductions sont téléchargées en arrière-plan comme pack de langue.",
    langPackSectionTitle: "Langue et packs de langue",
    installedBadge: "Installé",
    notInstalledBadge: "Non installé",
    downloadPack: "Télécharger",
    downloadingPack: "Téléchargement...",
    activeLang: "Actif",
    deletePack: "Supprimer",
    builtIn: "Intégré",
    navHome: "Accueil",
    navFavorites: "Favoris",
    navRecent: "Nouveaux",
    navLaunch: "Lancer",
    navLibrary: "Bibliothèque",
    navSettings: "Paramètres",
    allCategory: "Tout",
    freeOnly: "Gratuit",
    paidOnly: "Payant",
    installed: "Installé",
    free: "Gratuit",
    paid: "Payant",
    settingsTitle: "Paramètres",
    close: "Fermer",
  },
};

export function getUiStrings(lang: string): UiStrings {
  return STRINGS[(lang as AppLanguage) || "en"] ?? STRINGS.en;
}

export function detectSystemLanguage(): AppLanguage {
  if (typeof navigator === "undefined") return "en";
  const candidates =
    Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language || "en"];

  for (const raw of candidates) {
    const lc = String(raw || "").toLowerCase();
    if (lc.startsWith("ko")) return "ko";
    if (lc.startsWith("ja")) return "ja";
    if (lc.startsWith("zh")) return "zh-CN";
    if (lc.startsWith("es")) return "es";
    if (lc.startsWith("de")) return "de";
    if (lc.startsWith("fr")) return "fr";
    if (lc.startsWith("en")) return "en";
  }
  return "en";
}

/** Quick localized text helper: returns Korean when lang === "ko", English otherwise (or custom map). */
// App language for code outside React components (e.g. tauriApi errors).
// App keeps it in sync whenever the language setting changes.
let currentLang = "en";

export function setCurrentLanguage(lang: string) {
  currentLang = lang || "en";
}

export function currentLanguage(): string {
  return currentLang;
}

export function tr(
  lang: string,
  en: string,
  ko: string,
  extra?: Partial<Record<AppLanguage, string>>
): string {
  if (lang === "ko") return ko;
  if (extra && extra[lang as AppLanguage]) return extra[lang as AppLanguage]!;
  if (lang !== "en") {
    const translated = UI_PHRASES[lang as AppLanguage]?.[en];
    if (translated) return translated;
  }
  return en;
}

const UI_PHRASES: Partial<Record<AppLanguage, Record<string, string>>> = {
  ja: {
    "Loading catalog...": "カタログを読み込み中...",
    "Blender is running. Close Blender, then try again.": "Blenderが実行中です。Blenderを終了してから再試行してください。",
    "Check for Updates": "更新を確認",
    "Download Release": "リリースページを開く",
    "Install and restart": "ダウンロードしてインストール",
  },
  "zh-CN": {
    "Loading catalog...": "正在加载目录...",
    "Blender is running. Close Blender, then try again.": "Blender 正在运行。请先关闭 Blender 再试。",
    "Check for Updates": "检查更新",
    "Download Release": "打开下载页面",
    "Install and restart": "下载并安装",
  },
  es: {
    "Loading catalog...": "Cargando catálogo...",
    "Blender is running. Close Blender, then try again.": "Blender está en ejecución. Ciérralo e inténtalo de nuevo.",
    "Check for Updates": "Buscar actualizaciones",
    "Download Release": "Abrir página de descarga",
    "Install and restart": "Descargar e instalar",
  },
  de: {
    "Loading catalog...": "Katalog wird geladen...",
    "Blender is running. Close Blender, then try again.": "Blender läuft. Schließe Blender und versuche es erneut.",
    "Check for Updates": "Nach Updates suchen",
    "Download Release": "Download-Seite öffnen",
    "Install and restart": "Herunterladen und installieren",
  },
  fr: {
    "Loading catalog...": "Chargement du catalogue...",
    "Blender is running. Close Blender, then try again.": "Blender est en cours d'exécution. Fermez Blender puis réessayez.",
    "Check for Updates": "Rechercher des mises à jour",
    "Download Release": "Ouvrir la page de téléchargement",
    "Install and restart": "Télécharger et installer",
  },
};
