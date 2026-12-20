import { ALL_CATEGORIES_KEY } from "./catalogFilter.ts";

const CATEGORY_KO_MAP: Record<string, string> = {
  Modeling: "모델링",
  "Pipeline, I/O & 3D Scanning": "파이프라인 & 스캔",
  "Generator/Builder": "생성기 & 빌더",
  "Generative 3D & ComfyUI": "생성형 3D & AI",
  "MCP, Agents & Skills": "MCP & 에이전트",
  "Lighting, Camera & Video": "조명 & 카메라",
  Animation: "애니메이션",
  "Texture/UV": "텍스처 & UV",
  "Workflow, UI & Utilities": "워크플로우 & UI",
  GameDev: "게임 개발",
  "Synthetic Data & Benchmarks": "합성 데이터",
  "Render Engine": "렌더 엔진",
  "Simulation/Physics": "시뮬레이션 & 물리",
};

const CATEGORY_EN_SHORT: Record<string, string> = {
  Modeling: "Modeling",
  "Pipeline, I/O & 3D Scanning": "Pipeline & I/O",
  "Generator/Builder": "Generators",
  "Generative 3D & ComfyUI": "Generative 3D & AI",
  "MCP, Agents & Skills": "MCP & Agents",
  "Lighting, Camera & Video": "Lighting & Camera",
  Animation: "Animation",
  "Texture/UV": "Texture & UV",
  "Workflow, UI & Utilities": "Workflow & UI",
  GameDev: "GameDev",
  "Synthetic Data & Benchmarks": "Synthetic Data",
  "Render Engine": "Render Engines",
  "Simulation/Physics": "Simulation & Physics",
};

export function formatCategoryLabel(category: string, lang: string = "en"): string {
  if (category === ALL_CATEGORIES_KEY) {
    return lang === "ko" ? "전체" : "All";
  }
  if (lang === "ko") {
    return CATEGORY_KO_MAP[category] ?? category;
  }
  return CATEGORY_EN_SHORT[category] ?? category;
}

export function getCategoryKorean(category: string): string {
  return CATEGORY_KO_MAP[category] ?? "";
}
