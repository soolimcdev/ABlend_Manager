import { Star, StickyNote } from "lucide-react";
import type { Addon } from "../types";
import { AddonEmblem } from "./AddonEmblem";
import { formatCategoryLabel } from "../lib/categoryLabels";
import { compareVersions, formatStarCount } from "../lib/catalogFilter";
import { getUiStrings, tr } from "../lib/i18n";

interface AddonCardProps {
  addon: Addon;
  selected: boolean;
  isFavorite: boolean;
  isInstalled: boolean;
  hasUpdate?: boolean;
  language?: string;
  activeBlenderVersion?: string | null;
  preferKorean?: boolean;
  translatedDesc?: string | null;
  hasNote?: boolean;
  collectionNames?: string[];
  viewMode: "grid" | "list";
  rankNumber?: number;
  onToggleFavorite: (addonId: string) => void;
  onSelect: (addon: Addon) => void;
}

export function AddonCard({
  addon,
  selected,
  isFavorite,
  isInstalled,
  hasUpdate,
  language = "en",
  activeBlenderVersion = null,
  preferKorean = false,
  translatedDesc,
  hasNote,
  collectionNames,
  viewMode,
  rankNumber,
  onToggleFavorite,
  onSelect,
}: AddonCardProps) {
  const ui = getUiStrings(language);
  const description =
    translatedDesc ||
    (preferKorean ? addon.descriptionKo : null) ||
    addon.description ||
    "No description available.";
  const starText = formatStarCount(addon.githubStars);
  const minVer = addon.compatibility?.minBlenderVersion ?? null;
  const compatWarn =
    Boolean(minVer && activeBlenderVersion) &&
    compareVersions(activeBlenderVersion!, minVer!) < 0;
  const compatLabel = minVer ? `${minVer.replace(/\.0$/, "")}+` : null;
  const compatTitle = minVer
    ? compatWarn
      ? tr(language, `Requires Blender ${minVer}+ (current ${activeBlenderVersion})`, `최소 Blender ${minVer} 필요 (현재 ${activeBlenderVersion})`)
      : activeBlenderVersion
        ? tr(language, `Compatible with Blender ${activeBlenderVersion} (min ${minVer})`, `내 Blender ${activeBlenderVersion} 호환 (최소 ${minVer})`)
        : tr(language, `Requires Blender ${minVer}+`, `Blender ${minVer}+ 지원`)
    : "";
  const firstCol = collectionNames && collectionNames.length > 0 ? collectionNames[0] : null;

  if (viewMode === "grid") {
    return (
      <article
        className={`store-tile ${selected ? "selected" : ""}`}
        onClick={() => onSelect(addon)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(addon);
          }
        }}
      >
        <div className="tile-hero tile-hero-clean">
          {rankNumber && rankNumber <= 5 ? (
            <span
              className={`tile-ribbon ${rankNumber === 1 ? "ribbon-top" : ""}`}
            >
              TOP {rankNumber}
            </span>
          ) : (
            addon.isRecent && <span className="tile-ribbon ribbon-new">NEW</span>
          )}

          <button
            type="button"
            className={`tile-fav tile-fav-clean ${isFavorite ? "active" : ""}`}
            title={isFavorite ? ui.removeFavorite : ui.addFavorite}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(addon.id);
            }}
          >
            <Star
              size={14}
              strokeWidth={1.8}
              fill={isFavorite ? "currentColor" : "none"}
            />
          </button>

          <AddonEmblem addon={addon} size="lg" />
        </div>

        <div className="tile-body">
          <h3 className="tile-name" title={addon.name}>
            {addon.name}
          </h3>
          <p className="tile-desc">{description}</p>
          <div className="tile-footer">
            <span className="tile-meta-left">
              {starText ? (
                <span className="star-inline">
                  <Star size={11} strokeWidth={2} fill="currentColor" />
                  {starText}
                </span>
              ) : (
                addon.platform
              )}
              {hasNote && (
                <span className="tile-note-dot" title={ui.hasNote}>
                  <StickyNote size={11} strokeWidth={2} />
                </span>
              )}
              {compatLabel && (
                <span
                  className={`tile-compat ${compatWarn ? "warn" : "ok"}`}
                  title={compatTitle}
                >
                  {compatLabel}
                </span>
              )}
              {firstCol && (
                <span className="tile-col-chip" title={tr(language, `Collections: ${collectionNames?.join(", ")}`, `컬렉션: ${collectionNames?.join(", ")}`)}>
                  {firstCol}
                </span>
              )}
            </span>
            {hasUpdate ? (
              <span className="tile-pill update">{ui.update}</span>
            ) : isInstalled ? (
              <span className="tile-pill installed">{ui.installed}</span>
            ) : addon.isPaid ? (
              <span className="tile-pill paid">{ui.paid}</span>
            ) : (
              <span className="tile-pill free">{ui.free}</span>
            )}
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      className={`addon-card ${selected ? "selected" : ""}`}
      onClick={() => onSelect(addon)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(addon);
        }
      }}
    >
      <div className="card-header">
        <div className="card-title-wrap">
          <AddonEmblem addon={addon} size="sm" />
          <button
            type="button"
            className={`fav-btn ${isFavorite ? "active" : ""}`}
            title={isFavorite ? ui.removeFavorite : ui.addFavorite}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(addon.id);
            }}
          >
            <Star
              size={14}
              strokeWidth={1.8}
              fill={isFavorite ? "currentColor" : "none"}
            />
          </button>
          <h3 className="card-title">{addon.name}</h3>
          {addon.isRecent && <span className="badge badge-new">NEW</span>}
          {hasUpdate ? (
            <span className="badge badge-update">{ui.updateAvailable}</span>
          ) : (
            isInstalled && <span className="badge badge-installed">{ui.installed}</span>
          )}
          {hasNote && (
            <span className="badge badge-note" title={ui.hasNote}>
              <StickyNote size={11} strokeWidth={2} />
            </span>
          )}
          {firstCol && <span className="badge badge-collection">{firstCol}</span>}
        </div>

        <div className="badge-row">
          {starText && (
            <span className="badge badge-star star-inline">
              <Star size={11} strokeWidth={2} fill="currentColor" />
              {starText}
            </span>
          )}
          {compatLabel && (
            <span
              className={`badge ${compatWarn ? "badge-compat-warn" : "badge-compat-ok"}`}
              title={compatTitle}
            >
              Blender {compatLabel}
            </span>
          )}
          <span className={`badge ${addon.isPaid ? "badge-paid" : "badge-free"}`}>
            {addon.isPaid ? ui.paid : ui.free}
          </span>
          <span
            className={`badge ${addon.isGithub ? "badge-github" : "badge-external"}`}
          >
            {addon.isGithub ? "GitHub" : addon.platform}
          </span>
        </div>
      </div>

      <div className="card-meta">
        {formatCategoryLabel(addon.category, language)} &rsaquo; {addon.subcategory}
        {addon.addedDate ? `, ${ui.addedDate} ${addon.addedDate}` : ""}
      </div>

      <p className="card-desc">{description}</p>
    </article>
  );
}
