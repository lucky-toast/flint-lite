import type { Template } from "../../core/types";

export const SAVED_TEMPLATES_KEY = "flint-lite:saved-templates";

export type SavedTemplate = {
  id: string;
  name: string;
  paper: "letter" | "4x6";
  source: string;
  images: string[];
  savedAt: string;
  shopId?: string;
};

function isSavedTemplate(value: unknown): value is SavedTemplate {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    (v.paper === "letter" || v.paper === "4x6") &&
    typeof v.source === "string" &&
    Array.isArray(v.images) &&
    v.images.every((n) => typeof n === "string") &&
    typeof v.savedAt === "string" &&
    (v.shopId === undefined || typeof v.shopId === "string")
  );
}

function sortNewestFirst(list: SavedTemplate[]): SavedTemplate[] {
  return [...list].sort((a, b) => {
    const da = Date.parse(a.savedAt);
    const db = Date.parse(b.savedAt);
    if (Number.isNaN(da) && Number.isNaN(db)) return 0;
    if (Number.isNaN(da)) return 1;
    if (Number.isNaN(db)) return -1;
    return db - da;
  });
}

export function loadSavedTemplates(): SavedTemplate[] {
  try {
    const raw = localStorage.getItem(SAVED_TEMPLATES_KEY);
    if (raw == null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortNewestFirst(parsed.filter(isSavedTemplate));
  } catch {
    return [];
  }
}

/** Returns true on success, false when writing fails (e.g. storage full). */
export function persistSavedTemplates(list: SavedTemplate[]): boolean {
  try {
    localStorage.setItem(SAVED_TEMPLATES_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function generateSavedId(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return crypto.randomUUID();
    }
  } catch {
    // fall through
  }
  return `saved-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function entryToTemplate(entry: SavedTemplate): Template {
  return {
    id: entry.id,
    name: entry.name,
    builtIn: false,
    paper: entry.paper,
    source: entry.source,
  };
}

export function entryToImages(entry: SavedTemplate): string[] {
  return [...entry.images];
}

export function createSavedTemplate(
  name: string,
  template: Template,
  images: string[],
  shopId?: string,
): SavedTemplate {
  return {
    id: generateSavedId(),
    name,
    paper: template.paper,
    source: template.source,
    images: [...images],
    savedAt: new Date().toISOString(),
    ...(shopId !== undefined ? { shopId } : {}),
  };
}

export function updateSavedTemplate(
  existing: SavedTemplate,
  template: Template,
  images: string[],
): SavedTemplate {
  return {
    id: existing.id,
    name: existing.name,
    paper: template.paper,
    source: template.source,
    images: [...images],
    savedAt: new Date().toISOString(),
    ...(existing.shopId !== undefined ? { shopId: existing.shopId } : {}),
  };
}

/**
 * Inserts or overwrites an entry (keeping the newest first) and persists it.
 * Returns true on success, false when writing fails.
 */
export function upsertSavedTemplate(entry: SavedTemplate): boolean {
  const list = loadSavedTemplates();
  const rest = list.filter((e) => e.id !== entry.id);
  return persistSavedTemplates([entry, ...rest]);
}
