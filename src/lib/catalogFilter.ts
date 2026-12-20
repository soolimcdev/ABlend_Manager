import type { Addon, InstalledAddon, SortMode } from "../types";
import { getCategoryKorean } from "./categoryLabels.ts";

export const ALL_CATEGORIES_KEY = "__ALL__";

export interface CategoryCount {
  category: string;
  count: number;
}

export function computeCategoryCounts(
  addons: Addon[],
  priceFilter: "all" | "free" | "paid" = "all"
): CategoryCount[] {
  const scoped =
    priceFilter === "free"
      ? addons.filter((a) => !a.isPaid)
      : priceFilter === "paid"
        ? addons.filter((a) => a.isPaid)
        : addons;
  const map = new Map<string, number>();
  for (const addon of scoped) {
    map.set(addon.category, (map.get(addon.category) ?? 0) + 1);
  }
  const ordered = Array.from(map.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([category, count]) => ({ category, count }));

  return [{ category: ALL_CATEGORIES_KEY, count: scoped.length }, ...ordered];
}

export function filterAndSortAddons(
  addons: Addon[],
  options: {
    category: string;
    query: string;
    priceFilter: "all" | "free" | "paid";
    sourceFilter: "all" | "github" | "extensions";
    favoritesOnly: boolean;
    recentOnly: boolean;
    favoriteIds: Set<string>;
    sortMode: SortMode;
    translatedDescriptions?: Record<string, string>;
  }
): Addon[] {
  const q = options.query.trim().toLowerCase();
  const filtered = addons.filter((addon) => {
    if (
      options.category &&
      options.category !== ALL_CATEGORIES_KEY &&
      addon.category !== options.category
    ) {
      return false;
    }
    if (options.priceFilter === "free" && addon.isPaid) {
      return false;
    }
    if (options.priceFilter === "paid" && !addon.isPaid) {
      return false;
    }
    if (options.sourceFilter === "github" && !addon.isGithub) {
      return false;
    }
    if (options.sourceFilter === "extensions" && addon.platform !== "Blender Extensions") {
      return false;
    }
    if (options.favoritesOnly && !options.favoriteIds.has(addon.id)) {
      return false;
    }
    if (options.recentOnly && !addon.isRecent) {
      return false;
    }
    if (q) {
      const haystack = [
        addon.name,
        addon.description,
        addon.descriptionKo ?? "",
        options.translatedDescriptions?.[addon.id] ?? "",
        addon.category,
        getCategoryKorean(addon.category),
        addon.subcategory,
        addon.platform,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }
    return true;
  });

  if (options.sortMode === "popular") {
    return [...filtered].sort((a, b) => {
      const rank = (addon: Addon) => {
        if (addon.githubStars != null) return 2_000_000 + addon.githubStars;
        if (addon.platform === "Blender Extensions") return 1_000_000;
        return 0;
      };
      const diff = rank(b) - rank(a);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
  }

  if (options.sortMode === "recent") {
    return [...filtered].sort((a, b) => {
      const da = a.addedDate ?? "";
      const db = b.addedDate ?? "";
      if (db !== da) return db.localeCompare(da);
      if (Boolean(b.isRecent) !== Boolean(a.isRecent)) {
        return b.isRecent ? 1 : -1;
      }
      return a.name.localeCompare(b.name);
    });
  }

  if (options.sortMode === "name") {
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
  }

  return filtered;
}

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function findInstalledAddon(
  addon: Addon,
  installed: InstalledAddon[]
): InstalledAddon | null {
  if (installed.length === 0) return null;
  const nameKey = normalizeKey(addon.name);
  const repoKey = addon.githubRepo ? normalizeKey(addon.githubRepo.split("/")[1] ?? "") : "";
  const matches: InstalledAddon[] = [];
  for (const item of installed) {
    const modKey = normalizeKey(item.module.replace(/^bl_ext\.[^.]+\./, ""));
    const installedName = normalizeKey(item.name);
    const nameMatch = nameKey.length >= 4 && installedName === nameKey;
    const moduleMatch = repoKey.length >= 4 && modKey === repoKey;
    const moduleNameMatch = nameKey.length >= 4 && modKey === nameKey;
    if (nameMatch || moduleMatch || moduleNameMatch) matches.push(item);
  }
  return matches.length === 1 ? matches[0] : null;
}

export function isAddonInstalledLocally(
  addon: Addon,
  installed: InstalledAddon[]
): boolean {
  return findInstalledAddon(addon, installed) !== null;
}

export function hasAvailableUpdate(
  addon: Addon,
  installed: InstalledAddon | null
): boolean {
  if (!installed || !installed.version) return false;
  const remoteRaw = addon.downloadInfo?.releaseTag;
  if (!remoteRaw) return false;
  const remoteClean = remoteRaw.replace(/^v/i, "").trim();
  const localClean = installed.version.replace(/^v/i, "").trim();
  if (!/^\d/.test(remoteClean) || !/^\d/.test(localClean)) return false;
  return compareVersions(remoteClean, localClean) > 0;
}

export function compareVersions(current: string, minimum: string): number {
  const pa = current.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = minimum.split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const a = pa[i] ?? 0;
    const b = pb[i] ?? 0;
    if (a !== b) return a - b;
  }
  return 0;
}

export function formatStarCount(stars?: number | null): string | null {
  if (stars == null) return null;
  if (stars >= 1000) return `${(stars / 1000).toFixed(1)}k`;
  return String(stars);
}
