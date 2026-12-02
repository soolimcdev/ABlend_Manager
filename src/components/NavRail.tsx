import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Package, Play, Puzzle, Settings, Star, Zap } from "lucide-react";
import { getUiStrings, tr } from "../lib/i18n";
import type { RailTab } from "./TopBar";

interface NavRailProps {
  language?: string;
  activeTab: RailTab;
  onSelectTab: (tab: RailTab) => void;
  favoritesCount: number;
  recentCount: number;
  updateCount: number;
  blenderCount: number;
  hasGithubToken: boolean;
  hasActiveBlender: boolean;
  batchInstalling: boolean;
  onOpenInstalled: () => void;
  onOpenSettings: () => void;
  onLaunchBlender: () => void;
  onBatchInstallFavorites: () => void;
}

// Every rail icon keeps its outline in both states; the active state only
// fills it in, so the shape never changes when a tab is selected.

function RailSvg({ filled, children }: { filled: boolean; children: ReactNode }) {
  return (
    <svg
      className={filled ? "rail-icon-filled" : undefined}
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      fillRule="evenodd"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      overflow="visible"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function renderTabIcon(id: RailTab, active: boolean): ReactNode {
  const common = { size: 19, strokeWidth: 1.75 };
  const filled = active ? { className: "rail-icon-filled", fill: "currentColor" } : {};
  switch (id) {
    case "home":
      // Simple house outline (lucide House without the door).
      return (
        <RailSvg filled={active}>
          <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </RailSvg>
      );
    case "addons":
      return <Puzzle {...common} {...filled} />;
    case "recent":
      // Plain "NEW" lettering; selecting the tab makes it heavier (and accent-colored via CSS).
      return (
        <RailSvg filled={active}>
          <text
            x="12"
            y="16.6"
            textAnchor="middle"
            fontSize="11.5"
            fontWeight={active ? 900 : 700}
            fontFamily="'Segoe UI', system-ui, sans-serif"
            letterSpacing="-0.5"
            stroke="none"
            fill="currentColor"
          >
            NEW
          </text>
        </RailSvg>
      );
    case "ai":
      // Chip outline with the inner core cut out, plus the pins.
      return (
        <RailSvg filled={active}>
          <path d="M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M10 9h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z" />
          <path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2" fill="none" />
        </RailSvg>
      );
    case "favorites":
      return <Star {...common} {...filled} />;
  }
}

export function NavRail({
  language = "en",
  activeTab,
  onSelectTab,
  favoritesCount,
  recentCount,
  updateCount,
  blenderCount,
  hasGithubToken,
  hasActiveBlender,
  batchInstalling,
  onOpenInstalled,
  onOpenSettings,
  onLaunchBlender,
  onBatchInstallFavorites,
}: NavRailProps) {
  const railRef = useRef<HTMLElement | null>(null);
  const btnRefs = useRef<Partial<Record<RailTab, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ top: number; height: number; visible: boolean }>({
    top: 0,
    height: 22,
    visible: false,
  });

  useLayoutEffect(() => {
    const updateIndicator = () => {
      const rail = railRef.current;
      const btn = btnRefs.current[activeTab];
      if (!rail || !btn) {
        setIndicator((prev) => ({ ...prev, visible: false }));
        return;
      }
      const railRect = rail.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      const pillH = 22;
      const top = btnRect.top - railRect.top + (btnRect.height - pillH) / 2;
      setIndicator({ top, height: pillH, visible: true });
    };

    updateIndicator();
    window.addEventListener("resize", updateIndicator);
    return () => window.removeEventListener("resize", updateIndicator);
  }, [activeTab, hasActiveBlender, favoritesCount, recentCount, updateCount]);

  const ui = getUiStrings(language);
  const topItems: Array<{
    id: RailTab;
    label: string;
    badge?: number;
  }> = [
    { id: "home", label: ui.navHome },
    { id: "addons", label: ui.navAddons },
    { id: "recent", label: ui.navRecent, badge: recentCount },
    { id: "ai", label: ui.navAi },
    { id: "favorites", label: ui.navFavorites, badge: favoritesCount },
  ];

  return (
    <aside ref={railRef} className="nav-rail ms-store-rail" aria-label={tr(language, "Main menu", "주 메뉴")}>
      <div
        className={`rail-sliding-pill ${indicator.visible ? "visible" : ""}`}
        style={{
          transform: `translateY(${indicator.top}px)`,
          height: `${indicator.height}px`,
        }}
        aria-hidden="true"
      />

      <div className="rail-items">
        {topItems.map(({ id, label, badge }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              ref={(el) => {
                btnRefs.current[id] = el;
              }}
              type="button"
              className={`rail-btn ${isActive ? "active" : ""}`}
              onClick={() => onSelectTab(id)}
              title={label}
            >
              {renderTabIcon(id, isActive)}
              <span className="rail-label">{label}</span>
              {badge != null && badge > 0 && (
                <span className="rail-badge">{badge}</span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          className="rail-btn"
          onClick={onOpenInstalled}
          title={
            updateCount > 0
              ? tr(language, `${updateCount} add-on update(s) available`, `업데이트 가능한 애드온 ${updateCount}개`)
              : tr(language, "Manage add-ons installed in Blender", "블렌더에 설치된 애드온 관리")
          }
        >
          <Package size={19} strokeWidth={1.75} />
          <span className="rail-label">{ui.navLibrary}</span>
          {updateCount > 0 && <span className="rail-badge">{updateCount}</span>}
        </button>
      </div>

      <div className="rail-bottom">
        {hasActiveBlender && (
          <button
            type="button"
            className="rail-btn rail-launch"
            onClick={onLaunchBlender}
            title={tr(language, "Launch the selected Blender", "선택한 블렌더 바로 실행")}
          >
            <Play size={18} strokeWidth={1.9} />
            <span className="rail-label">{ui.navLaunch}</span>
          </button>
        )}

        <button
          type="button"
          className="rail-btn"
          onClick={onOpenSettings}
          title={`${ui.settingsTitle} (${tr(language, `${blenderCount} Blender detected`, `블렌더 ${blenderCount}개 감지`)}${hasGithubToken ? tr(language, ", GitHub token saved", ", GitHub 토큰 등록됨") : ""})`}
        >
          <Settings size={19} strokeWidth={1.75} />
          <span className="rail-label">{ui.navSettings}</span>
        </button>

        {favoritesCount > 0 && (
          <button
            type="button"
            className="rail-btn rail-install"
            disabled={batchInstalling}
            onClick={onBatchInstallFavorites}
            title={tr(language, "Install all favorites", "즐겨찾기 일괄 설치")}
          >
            <Zap size={17} strokeWidth={1.9} />
            <span className="rail-label">
              {batchInstalling ? ui.navInstalling : ui.navBatchInstall}
            </span>
          </button>
        )}
      </div>
    </aside>
  );
}
