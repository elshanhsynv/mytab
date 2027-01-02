import { APP_CONFIG, isExtension } from '../config';
import { state } from '../core/state';
import { storage } from '../core/storage';
import type { BookmarkItem, RecentlyOpened } from '../types';
import { asArray, isRecord, normalizeFavoriteUrl, sanitizeStoredItems } from '../utils/dashboard-data';

const key = APP_CONFIG.STORAGE_KEYS.RECENT;
const maxItems = APP_CONFIG.RECENT.MAX_ITEMS;
const empty: RecentlyOpened = { enabled: false, generation: '', items: [] };

export type RecentPosition = { generation: string; index: number };

export async function initRecentlyOpened(): Promise<void> {
  let changed = false;
  const receive = (value: unknown) => {
    changed = true;
    state.set('recentlyOpened', readHistory(value));
  };
  if (isExtension) {
    chrome?.storage?.onChanged.addListener((changes, area) => {
      if (area === 'local' && key in changes) receive(changes[key].newValue);
    });
  } else {
    window.addEventListener('storage', (event) => {
      if (event.key === key || event.key === null) {
        void storage.get(key, null).then(receive);
      }
    });
  }

  try {
    const saved = await storage.get<unknown>(key, null);
    if (!changed) receive(saved);
    if (Array.isArray(saved)) {
      // The old array was collected before users could opt in.
      await withHistoryLock(async () => {
        if (Array.isArray(await storage.get(key, null))) await storage.remove(key);
      });
    }
  } catch (error) {
    console.error('Could not load Recently opened.', error);
  }
}

export function setRecentlyOpenedEnabled(enabled: boolean): Promise<void> {
  return changeHistory((current) => current.enabled === enabled
    ? current
    : { enabled, generation: crypto.randomUUID(), items: [] });
}

export function clearRecentlyOpened(): Promise<void> {
  return changeHistory((current) => ({ ...current, generation: crypto.randomUUID(), items: [] }));
}

export function recordRecentlyOpened(bookmark: BookmarkItem): Promise<void> | undefined {
  const { enabled, generation } = state.get('recentlyOpened');
  if (!enabled) return;
  const item = toRecentItem(bookmark);
  if (!item) return;

  return safelyChange((current) => current.enabled && current.generation === generation
    ? { ...current, items: [item, ...current.items.filter((entry) => entry.url !== item.url)].slice(0, maxItems) }
    : current);
}

export function getRecentPosition(id: string): RecentPosition | undefined {
  const { generation, items } = state.get('recentlyOpened');
  const index = items.findIndex((item) => item.id === id);
  if (index >= 0) return { generation, index };
}

export function removeRecentlyOpened(ids: readonly string[]): void {
  if (ids.length === 0 || !state.get('recentlyOpened').enabled) return;
  const removed = new Set(ids);
  void safelyChange((current) => {
    const items = current.items.filter((item) => !removed.has(item.id));
    return items.length === current.items.length ? current : { ...current, items };
  });
}

export function restoreRecentlyOpened(item: BookmarkItem, position: RecentPosition): void {
  const restored = toRecentItem(item);
  if (!restored) return;
  void safelyChange((current) => {
    if (!current.enabled || current.generation !== position.generation ||
        current.items.some((entry) => entry.url === restored.url)) return current;
    const items = [...current.items];
    items.splice(position.index, 0, restored);
    return { ...current, items: items.slice(0, maxItems) };
  });
}

function toRecentItem({ id, title, url, source, folderPath }: BookmarkItem): BookmarkItem | undefined {
  const normalized = normalizeFavoriteUrl(url);
  if (normalized) return { id, title, url: normalized, source, folderPath };
}

function readHistory(value: unknown): RecentlyOpened {
  if (!isRecord(value) || value.enabled !== true || typeof value.generation !== 'string') return empty;
  return { enabled: true, generation: value.generation, items: sanitizeStoredItems(asArray(value.items)).slice(0, maxItems) };
}

function changeHistory(update: (current: RecentlyOpened) => RecentlyOpened): Promise<void> {
  return withHistoryLock(async () => {
    const current = readHistory(await storage.get(key, null));
    const next = update(current);
    if (next !== current) await storage.set(key, next);
    if (!isExtension) state.set('recentlyOpened', next);
  });
}

function safelyChange(update: (current: RecentlyOpened) => RecentlyOpened): Promise<void> {
  return changeHistory(update).catch((error: unknown) => console.error('Could not update Recently opened.', error));
}

function withHistoryLock(operation: () => Promise<void>): Promise<void> {
  // Read and update under the same lock so a second dashboard can't overwrite
  // a clear, an opt-out, or an open recorded by another tab.
  return navigator.locks ? navigator.locks.request(key, operation) : operation();
}
