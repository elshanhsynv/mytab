import { APP_CONFIG, isExtension } from '../config';
import { state } from '../core/state';
import { storage } from '../core/storage';
import type { FavoriteLibrary } from '../types';
import { asArray, isRecord, sanitizeFavoriteLibrary } from '../utils/dashboard-data';
import { getFavoriteGroup, isFavoriteGroupName, MAX_GROUP_NAME_LENGTH } from '../utils/favorite-groups';

const key = APP_CONFIG.STORAGE_KEYS.FAVORITES;

export async function initFavorites(): Promise<void> {
  let changed = false;
  storage.watch(key, (value) => {
    changed = true;
    publish(readLibrary(value));
  });
  const saved = await storage.get<unknown>(key, null);
  if (!Array.isArray(saved)) {
    if (!changed) publish(readLibrary(saved));
    return;
  }

  // Persist any IDs assigned by sanitizing older Favorites before editing them.
  await storage.withLock(key, async () => {
    const latest = await storage.get<unknown>(key, null);
    const library = readLibrary(latest);
    if (Array.isArray(latest)) await storage.set(key, library);
    publish(library);
  });
}

export function updateFavorites(update: (current: FavoriteLibrary) => FavoriteLibrary): Promise<void> {
  // Group definitions and their memberships are saved together using the
  // latest library, so edits from two open tabs don't overwrite each other.
  return storage.withLock(key, async () => {
    const current = readLibrary(await storage.get<unknown>(key, []));
    const next = update(current);
    if (next !== current) await storage.set(key, next);
    if (!isExtension) publish(next);
  });
}

export async function saveFavoriteGroup(rawName: string, existingId?: string): Promise<string> {
  const name = rawName.trim();
  if (!name) throw new Error('Enter a group name.');
  if (name.length > MAX_GROUP_NAME_LENGTH) throw new Error(`Use ${MAX_GROUP_NAME_LENGTH} characters or fewer.`);
  if (!isFavoriteGroupName(name)) throw new Error('That name is reserved. Choose another name.');

  const id = existingId ?? `favorite-group-${crypto.randomUUID()}`;
  await updateFavorites((current) => {
    if (existingId) requireFavoriteGroup(current, existingId);
    if (current.groups.some((group) => group.id !== id && group.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('A group with that name already exists.');
    }
    const groups = existingId
      ? current.groups.map((group) => group.id === id ? { id, name } : group)
      : [...current.groups, { id, name }];
    return { ...current, groups };
  });
  return id;
}

export function deleteFavoriteGroup(id: string): Promise<void> {
  return updateFavorites((current) => ({
    groups: current.groups.filter((group) => group.id !== id),
    items: current.items.map((item) => item.favoriteGroupId === id ? { ...item, favoriteGroupId: undefined } : item),
  }));
}

export function requireFavoriteGroup(library: FavoriteLibrary, id?: string): void {
  if (id && !getFavoriteGroup(library.groups, id)) throw new Error('This Favorites group no longer exists.');
}

function readLibrary(value: unknown): FavoriteLibrary {
  if (Array.isArray(value)) return sanitizeFavoriteLibrary(value, []);
  return isRecord(value)
    ? sanitizeFavoriteLibrary(asArray(value.items), asArray(value.groups))
    : { items: [], groups: [] };
}

function publish(library: FavoriteLibrary): void {
  state.set('favoriteLibrary', library);
  const activeId = state.get('activeFavoriteGroupId');
  if (activeId && !getFavoriteGroup(library.groups, activeId)) state.set('activeFavoriteGroupId', '');
}
