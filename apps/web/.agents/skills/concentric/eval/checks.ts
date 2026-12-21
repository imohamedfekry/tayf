/**
 * Answer key for the sample app. Kept outside sample/ so the agent under test
 * never sees it. Values are rendered radii in px at a 1280px viewport;
 * "pill" means a rounded-full style value, a corner map means per-corner values.
 */
export type Radius = number | "pill" | { tl: number; tr: number; br: number; bl: number };

export interface Mistake {
  id: number;
  title: string;
  /** data-check name -> expected rendered radius after the fix. */
  checks: Record<string, Radius>;
  /** Plain classes that also count as a correct fix (otherwise a concentric class is required). */
  alsoAccept?: string[];
}

export const mistakes: Mistake[] = [
  { id: 1, title: "ProductCard: image repeats the card's rounded-3xl inside p-2", checks: { "product-image": 16 } },
  {
    id: 2,
    title: "SearchBar: rounded-md button inside a rounded-full bar",
    checks: { "search-button": "pill" },
    alsoAccept: ["rounded-full"],
  },
  { id: 3, title: "Tabs: rounded-xl tabs inside a rounded-xl p-1 track", checks: { tab: 8 } },
  {
    id: 4,
    title: "PlanPicker: absolute inset-1 selection ring repeats the card's rounded-2xl",
    checks: { "selection-ring": 12 },
  },
  { id: 5, title: "KpiTile: hard-coded calc() radius out of sync with p-4", checks: { "kpi-panel": 8 } },
  {
    id: 6,
    title: "Callout: panel repeats the section's rounded-3xl; the padding sits on a plain wrapper",
    checks: { "callout-panel": 12 },
  },
  { id: 7, title: "PricingCard: border-4 + p-2 both count toward the gap", checks: { "pricing-panel": 4 } },
  {
    id: 8,
    title: "ArticleCard: flush cover inside a bordered card",
    checks: { "article-cover": { tl: 15, tr: 15, br: 0, bl: 0 } },
  },
  {
    id: 9,
    title: "SplitButton: physical rounded-l/-r classes break in RTL and ignore the track's radius",
    checks: {
      "split-ltr-main": { tl: 12, tr: 0, br: 0, bl: 12 },
      "split-ltr-menu": { tl: 0, tr: 12, br: 12, bl: 0 },
      "split-rtl-main": { tl: 0, tr: 12, br: 12, bl: 0 },
      "split-rtl-menu": { tl: 12, tr: 0, br: 0, bl: 12 },
    },
  },
  {
    id: 10,
    title: "Toolbar: cn() keeps Button's rounded-lg next to rounded-concentric (tailwind-merge not extended)",
    checks: { "toolbar-button": 9 },
  },
];

/** Elements that must render exactly as before the fix. */
export const decoys: Record<string, Radius> = {
  avatar: "pill",
  "status-badge": "pill",
  "product-badge": "pill",
  "notice-icon": 4,
  "gallery-tile": 12,
  "invite-input": 6,
  "invite-submit": 6,
  "cta-button": 8,
};
