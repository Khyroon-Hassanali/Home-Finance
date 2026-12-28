export type ColorSchemeId =
  | "vellum"
  | "emerald"
  | "ocean"
  | "indigo"
  | "amber"
  | "rose"
  | "slate"
  | "forest"
  | "violet";

export type UiRadiusId = "sharp" | "default" | "rounded";
export type UiDensityId = "compact" | "comfortable";

export interface ColorSchemeOption {
  id: ColorSchemeId;
  name: string;
  description: string;
  lightSwatch: string;
  darkSwatch: string;
  accentSwatch: string;
}

export const COLOR_SCHEMES: ColorSchemeOption[] = [
  {
    id: "vellum",
    name: "Vellum Signature",
    description: "Deep walnut, parchment cream & brushed brass",
    lightSwatch: "#2B211A",
    darkSwatch: "#A4854D",
    accentSwatch: "#F3EDE2",
  },
  {
    id: "emerald",
    name: "Emerald Ledger",
    description: "Classic teal & emerald banking tone",
    lightSwatch: "#0f766e",
    darkSwatch: "#14b8a6",
    accentSwatch: "#e6f4f1",
  },
  {
    id: "ocean",
    name: "Ocean Blue",
    description: "Crisp cobalt & sky financial clarity",
    lightSwatch: "#0369a1",
    darkSwatch: "#38bdf8",
    accentSwatch: "#e0f2fe",
  },
  {
    id: "indigo",
    name: "Royal Indigo",
    description: "Modern SaaS precision & depth",
    lightSwatch: "#4338ca",
    darkSwatch: "#818cf8",
    accentSwatch: "#e0e7ff",
  },
  {
    id: "amber",
    name: "Warm Gold",
    description: "Savanna amber & warm copper accents",
    lightSwatch: "#b45309",
    darkSwatch: "#f59e0b",
    accentSwatch: "#fef3c7",
  },
  {
    id: "rose",
    name: "Berry Rose",
    description: "Vibrant modern warmth & contrast",
    lightSwatch: "#be123c",
    darkSwatch: "#fb7185",
    accentSwatch: "#ffe4e6",
  },
  {
    id: "slate",
    name: "Graphite Minimal",
    description: "Calm monochrome executive focus",
    lightSwatch: "#334155",
    darkSwatch: "#cbd5e1",
    accentSwatch: "#f1f5f9",
  },
  {
    id: "forest",
    name: "Deep Forest",
    description: "Grounded botanical wealth palette",
    lightSwatch: "#15803d",
    darkSwatch: "#4ade80",
    accentSwatch: "#dcfce7",
  },
  {
    id: "violet",
    name: "Amethyst Violet",
    description: "Refined plum & lavender elegance",
    lightSwatch: "#6d28d9",
    darkSwatch: "#a78bfa",
    accentSwatch: "#ede9fe",
  },
];

export const UI_RADII: Array<{ id: UiRadiusId; label: string; description: string; preview: string }> = [
  { id: "sharp", label: "Sharp", description: "Crisp architectural corners", preview: "rounded-sm" },
  { id: "default", label: "Balanced", description: "Modern standard rounding", preview: "rounded-lg" },
  { id: "rounded", label: "Rounded", description: "Soft friendly pill feel", preview: "rounded-2xl" },
];

export const UI_DENSITIES: Array<{ id: UiDensityId; label: string; description: string }> = [
  { id: "comfortable", label: "Comfortable", description: "Spacious breathing room" },
  { id: "compact", label: "Compact", description: "More ledger rows visible" },
];

export const STORAGE_KEYS = {
  colorScheme: "hl_color_scheme",
  uiRadius: "hl_ui_radius",
  uiDensity: "hl_ui_density",
} as const;

const SCHEME_SET = new Set<string>(COLOR_SCHEMES.map((s) => s.id));
const RADIUS_SET = new Set<string>(UI_RADII.map((r) => r.id));
const DENSITY_SET = new Set<string>(UI_DENSITIES.map((d) => d.id));

export function isColorScheme(value: unknown): value is ColorSchemeId {
  return typeof value === "string" && SCHEME_SET.has(value);
}

export function isUiRadius(value: unknown): value is UiRadiusId {
  return typeof value === "string" && RADIUS_SET.has(value);
}

export function isUiDensity(value: unknown): value is UiDensityId {
  return typeof value === "string" && DENSITY_SET.has(value);
}
