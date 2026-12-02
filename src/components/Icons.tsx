import {
  Aperture,
  Box,
  Camera,
  Clapperboard,
  Cpu,
  FlaskConical,
  Gamepad2,
  Layers,
  LayoutGrid,
  Palette,
  Puzzle,
  Share2,
  Sliders,
  Wand2,
  Waves,
  type LucideIcon,
} from "lucide-react";
import { ALL_CATEGORIES_KEY } from "../lib/catalogFilter";

const CATEGORY_ICON_MAP: Record<string, LucideIcon> = {
  Modeling: Box,
  "Pipeline, I/O & 3D Scanning": Share2,
  "Generator/Builder": Layers,
  "Generative 3D & ComfyUI": Wand2,
  "MCP, Agents & Skills": Cpu,
  "Lighting, Camera & Video": Camera,
  Animation: Clapperboard,
  "Texture/UV": Palette,
  "Workflow, UI & Utilities": Sliders,
  GameDev: Gamepad2,
  "Synthetic Data & Benchmarks": FlaskConical,
  "Render Engine": Aperture,
  "Simulation/Physics": Waves,
};

export function getCategoryIconComponent(category: string): LucideIcon {
  if (category === ALL_CATEGORIES_KEY) return LayoutGrid;
  return CATEGORY_ICON_MAP[category] ?? Puzzle;
}

export function CategoryIcon({
  category,
  size = 15,
  strokeWidth = 1.75,
  filled = false,
}: {
  category: string;
  size?: number;
  strokeWidth?: number;
  filled?: boolean;
}) {
  const Icon = getCategoryIconComponent(category);
  return (
    <Icon
      size={size}
      strokeWidth={filled ? 1.9 : strokeWidth}
      fill={filled ? "currentColor" : "none"}
    />
  );
}
