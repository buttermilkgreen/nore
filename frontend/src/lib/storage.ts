/**
 * One-time client-side migration from legacy `shipsy_*` browser storage keys
 * to `nore_*` keys so existing users keep their theme, dashboard layout,
 * locked map view, daily story badge state, onboarding dismissal, and admin session.
 */

const LEGACY_LOCAL_STORAGE_KEYS: ReadonlyArray<readonly [oldKey: string, newKey: string]> = [
  ["shipsy_theme", "nore_theme"],
  ["shipsy_dashboard_layout", "nore_dashboard_layout"],
  ["shipsy_show_bbox", "nore_show_bbox"],
  ["shipsy_locked_view", "nore_locked_view"],
  ["shipsy_map_minimized", "nore_map_minimized"],
  ["shipsy_story_last_viewed", "nore_story_last_viewed"],
  ["shipsy_onboarding_dismissed", "nore_onboarding_dismissed"],
];

const LEGACY_SESSION_STORAGE_KEYS: ReadonlyArray<readonly [oldKey: string, newKey: string]> = [
  ["shipsy_admin_token", "nore_admin_token"],
];

function migrateStorage(
  storage: Storage,
  pairs: ReadonlyArray<readonly [oldKey: string, newKey: string]>
): void {
  for (const [oldKey, newKey] of pairs) {
    try {
      const legacyValue = storage.getItem(oldKey);
      if (legacyValue !== null) {
        if (storage.getItem(newKey) === null) {
          storage.setItem(newKey, legacyValue);
        }
        storage.removeItem(oldKey);
      }
    } catch {
      // Ignore storage errors (e.g. private browsing / restricted iframe)
    }
  }
}

export function migrateLegacyStorageKeys(): void {
  if (typeof window === "undefined") return;
  migrateStorage(window.localStorage, LEGACY_LOCAL_STORAGE_KEYS);
  migrateStorage(window.sessionStorage, LEGACY_SESSION_STORAGE_KEYS);
}
