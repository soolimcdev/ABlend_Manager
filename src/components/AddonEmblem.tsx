import { useEffect, useState } from "react";
import type { Addon } from "../types";
import { CategoryIcon } from "./Icons";

export function getAddonAvatarUrl(addon: Addon): string | null {
  if (addon.githubRepo) {
    const owner = addon.githubRepo.split("/")[0];
    if (owner) {
      return `https://github.com/${owner}.png?size=120`;
    }
  }
  return null;
}

interface AddonEmblemProps {
  addon: Addon;
  size?: "sm" | "md" | "lg";
}

export function AddonEmblem({ addon, size = "md" }: AddonEmblemProps) {
  const [imgError, setImgError] = useState(false);
  const avatarUrl = getAddonAvatarUrl(addon);
  useEffect(() => {
    setImgError(false);
  }, [avatarUrl]);
  const iconSize = size === "lg" ? 24 : size === "md" ? 20 : 14;

  if (avatarUrl && !imgError) {
    return (
      <div className={`emblem-box emblem-${size}`}>
        <img
          src={avatarUrl}
          alt={addon.name}
          loading="lazy"
          onError={() => setImgError(true)}
        />
      </div>
    );
  }

  return (
    <div className={`emblem-box emblem-${size} emblem-vector`}>
      <CategoryIcon category={addon.category} size={iconSize} strokeWidth={1.75} />
    </div>
  );
}
