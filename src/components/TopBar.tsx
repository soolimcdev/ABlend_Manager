import { forwardRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Minus,
  Moon,
  RefreshCw,
  Search,
  Square,
  Sun,
  X,
} from "lucide-react";
import { getUiStrings, tr } from "../lib/i18n";
import { isTauriRuntime } from "../lib/tauriApi";

export type RailTab = "home" | "addons" | "ai" | "favorites" | "recent";

interface TopBarProps {
  language?: string;
  query: string;
  onQueryChange: (value: string) => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  syncing: boolean;
  onRefresh: () => void;
}

export const TopBar = forwardRef<HTMLInputElement, TopBarProps>(function TopBar(
  {
    language = "en",
    query,
    onQueryChange,
    theme,
    onToggleTheme,
    syncing,
    onRefresh,
  },
  searchRef
) {
  const ui = getUiStrings(language);

  function handleMinimize() {
    if (isTauriRuntime()) void getCurrentWindow().minimize();
  }

  function handleToggleMaximize() {
    if (isTauriRuntime()) void getCurrentWindow().toggleMaximize();
  }

  function handleClose() {
    if (isTauriRuntime()) void getCurrentWindow().close();
  }

  return (
    <header
      className="top-bar frameless-top-bar"
      data-tauri-drag-region
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button, input")) return;
        handleToggleMaximize();
      }}
    >
      <div className="brand" data-tauri-drag-region>
        <img src="/logo.png" alt="ABlend Manager" className="brand-logo-img" />
        <span className="brand-title">ABlend Manager</span>
      </div>

      <div className="top-center" data-tauri-drag-region>
        <div className="search-wrap">
          <Search size={15} strokeWidth={1.8} className="search-icon" />
          <input
            ref={searchRef}
            type="search"
            className="search-input search-input-with-icon"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={ui.searchPlaceholder}
          />
        </div>

        <button
          type="button"
          className={`top-tool-btn ${syncing ? "active" : ""}`}
          title={syncing ? ui.syncingTooltip : ui.refreshTooltip}
          aria-label={tr(language, "Refresh", "새로고침")}
          disabled={syncing}
          onClick={onRefresh}
        >
          <RefreshCw
            size={15}
            strokeWidth={1.9}
            className={syncing ? "spin" : ""}
          />
        </button>
      </div>

      <div className="top-actions">
        <button
          type="button"
          className={`top-tool-btn ${theme === "dark" ? "active" : ""}`}
          onClick={onToggleTheme}
          title={theme === "dark" ? ui.lightMode : ui.darkMode}
          aria-label={theme === "dark" ? ui.lightMode : ui.darkMode}
        >
          {theme === "dark" ? (
            <Sun size={15} strokeWidth={1.9} fill="currentColor" />
          ) : (
            <Moon size={15} strokeWidth={1.9} />
          )}
        </button>

        <div className="win-controls" aria-label={tr(language, "Window controls", "창 제어")}>
          <button
            type="button"
            className="win-btn"
            onClick={handleMinimize}
            title={ui.minimize}
            aria-label={tr(language, "Minimize", "최소화")}
          >
            <Minus size={14} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="win-btn"
            onClick={handleToggleMaximize}
            title={ui.maximize}
            aria-label={tr(language, "Maximize", "최대화")}
          >
            <Square size={11} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            className="win-btn win-btn-close"
            onClick={handleClose}
            title={ui.close}
            aria-label={tr(language, "Close", "닫기")}
          >
            <X size={14} strokeWidth={1.9} />
          </button>
        </div>
      </div>
    </header>
  );
});
