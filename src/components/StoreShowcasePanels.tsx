import { ChevronRight, Star } from "lucide-react";
import type { Addon, InstalledAddon } from "../types";
import { isAddonInstalledLocally } from "../lib/catalogFilter";
import { AddonEmblem } from "./AddonEmblem";
import { formatStarCount } from "../lib/catalogFilter";
import { getUiStrings } from "../lib/i18n";

interface StoreShowcasePanelsProps {
  language?: string;
  activeLangPack?: Record<string, string>;
  addons: Addon[];
  installedAddons: InstalledAddon[];
  selectedAddonId: string | null;
  loadingPopularity: boolean;
  onSelect: (addon: Addon) => void;
  onOpenAllPopular: () => void;
  onOpenFreePopular: () => void;
  onOpenAiTab: () => void;
  onOpenRecentTab: () => void;
}

function ShowcaseRow({
  addon,
  rank,
  selected,
  installed,
  language,
  translatedDesc,
  onSelect,
}: {
  addon: Addon;
  rank?: number;
  selected: boolean;
  installed: boolean;
  language: string;
  translatedDesc?: string | null;
  onSelect: (addon: Addon) => void;
}) {
  const ui = getUiStrings(language);
  const starText = formatStarCount(addon.githubStars);
  return (
    <button
      type="button"
      className={`showcase-item ${selected ? "selected" : ""}`}
      onClick={() => onSelect(addon)}
    >
      {rank != null && (
        <span className={`showcase-rank ${rank <= 3 ? `rank-${rank}` : ""}`}>
          {rank}
        </span>
      )}
      <AddonEmblem addon={addon} size="md" />
      <div className="showcase-item-body">
        <div className="showcase-item-name" title={addon.name}>
          {addon.name}
        </div>
        <div className="showcase-item-sub">
          {translatedDesc || (language === "ko" ? addon.descriptionKo : null) || addon.description}
        </div>
        <div className="showcase-item-footer">
          <span className="showcase-star">
            {starText ? (
              <span className="star-inline">
                <Star size={11} strokeWidth={2} fill="currentColor" />
                {starText}
              </span>
            ) : (
              addon.platform
            )}
          </span>
          {installed ? (
            <span className="tile-pill installed">{ui.installed}</span>
          ) : addon.isPaid ? (
            <span className="tile-pill paid">{ui.paid}</span>
          ) : (
            <span className="tile-pill free">{ui.free}</span>
          )}
        </div>
      </div>
    </button>
  );
}

export function StoreShowcasePanels({
  language = "en",
  activeLangPack = {},
  addons,
  installedAddons,
  selectedAddonId,
  loadingPopularity,
  onSelect,
  onOpenAllPopular,
  onOpenFreePopular,
  onOpenAiTab,
  onOpenRecentTab,
}: StoreShowcasePanelsProps) {
  if (addons.length === 0) return null;
  const ui = getUiStrings(language);

  const mostStarred = [...addons]
    .filter((a) => a.isGithub)
    .sort((a, b) => (b.githubStars ?? -1) - (a.githubStars ?? -1))
    .slice(0, 6);

  const freePopular = [...addons]
    .filter((a) => !a.isPaid && a.section === "Add-ons")
    .sort((a, b) => {
      const sa = (a.githubStars ?? -1) * 10 + (a.isGithub ? 1 : 0);
      const sb = (b.githubStars ?? -1) * 10 + (b.isGithub ? 1 : 0);
      return sb - sa;
    })
    .slice(0, 6);

  const aiPopular = [...addons]
    .filter(
      (a) =>
        a.section === "AI & MCP" ||
        a.category.includes("MCP") ||
        a.category.includes("Generative")
    )
    .sort((a, b) => (b.githubStars ?? -1) - (a.githubStars ?? -1))
    .slice(0, 6);

  const recentItems = [...addons]
    .filter((a) => a.isRecent)
    .sort((a, b) => (b.addedDate ?? "").localeCompare(a.addedDate ?? ""))
    .slice(0, 4);

  return (
    <div className="home-sections">
      <section className="showcase-grid">
        <div className="showcase-panel">
          <div className="showcase-panel-head">
            <button
              type="button"
              className="showcase-head-btn"
              onClick={onOpenAllPopular}
            >
              <span>{ui.topStarred}</span>
              <ChevronRight size={16} strokeWidth={2.2} />
            </button>
            <span className="panel-sub-tag">
              {loadingPopularity ? ui.loadingStars : ui.byGithubStars}
            </span>
          </div>
          <div className="showcase-items">
            {mostStarred.map((addon, idx) => (
              <ShowcaseRow
                key={addon.id}
                addon={addon}
                rank={idx + 1}
                selected={addon.id === selectedAddonId}
                installed={isAddonInstalledLocally(addon, installedAddons)}
                language={language}
                translatedDesc={language !== "en" ? activeLangPack[addon.id] ?? null : null}
                onSelect={onSelect}
              />
            ))}
          </div>
        </div>

        <div className="showcase-panel">
          <div className="showcase-panel-head">
            <button
              type="button"
              className="showcase-head-btn"
              onClick={onOpenFreePopular}
            >
              <span>{ui.freePopular}</span>
              <ChevronRight size={16} strokeWidth={2.2} />
            </button>
            <span className="panel-sub-tag">{ui.freeOneClick}</span>
          </div>
          <div className="showcase-items">
            {freePopular.map((addon, idx) => (
              <ShowcaseRow
                key={addon.id}
                addon={addon}
                rank={idx + 1}
                selected={addon.id === selectedAddonId}
                installed={isAddonInstalledLocally(addon, installedAddons)}
                language={language}
                translatedDesc={language !== "en" ? activeLangPack[addon.id] ?? null : null}
                onSelect={onSelect}
              />
            ))}
          </div>
        </div>
      </section>

      <section className="showcase-panel">
        <div className="showcase-panel-head">
          <button
            type="button"
            className="showcase-head-btn"
            onClick={onOpenAiTab}
          >
            <span>{ui.aiPopular}</span>
            <ChevronRight size={16} strokeWidth={2.2} />
          </button>
          <span className="panel-sub-tag">AI &amp; MCP</span>
        </div>
        <div className="showcase-items">
          {aiPopular.map((addon, idx) => (
            <ShowcaseRow
              key={addon.id}
              addon={addon}
              rank={idx + 1}
              selected={addon.id === selectedAddonId}
              installed={isAddonInstalledLocally(addon, installedAddons)}
              language={language}
              translatedDesc={language !== "en" ? activeLangPack[addon.id] ?? null : null}
              onSelect={onSelect}
            />
          ))}
        </div>
      </section>

      {recentItems.length > 0 && (
        <section className="showcase-panel">
          <div className="showcase-panel-head">
            <button
              type="button"
              className="showcase-head-btn"
              onClick={onOpenRecentTab}
            >
              <span>{ui.recentAdded}</span>
              <ChevronRight size={16} strokeWidth={2.2} />
            </button>
            <span className="panel-sub-tag">NEW</span>
          </div>
          <div className="showcase-items">
            {recentItems.map((addon) => (
              <ShowcaseRow
                key={addon.id}
                addon={addon}
                selected={addon.id === selectedAddonId}
                installed={isAddonInstalledLocally(addon, installedAddons)}
                language={language}
                translatedDesc={language !== "en" ? activeLangPack[addon.id] ?? null : null}
                onSelect={onSelect}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
