import { APP_CONFIG } from '../config';
import type { BookmarkItem, DashboardSettings, FavoriteGroup, FavoriteLibrary } from '../types';
import { isFavoriteGroupName } from './favorite-groups';

export function getLegacyWallpaperUrl(value: unknown): string {
  return isRecord(value) && typeof value.wallpaperUrl === 'string' ? value.wallpaperUrl : '';
}

export function clampGridRows(value: unknown): number {
  return clampGridDimension(value, APP_CONFIG.GRID.DEFAULT_ROWS, 1, APP_CONFIG.GRID.MAX_ROWS);
}

export function clampGridColumns(value: unknown): number {
  return clampGridDimension(
    value,
    APP_CONFIG.GRID.DEFAULT_COLUMNS,
    APP_CONFIG.GRID.MIN_COLUMNS,
    APP_CONFIG.GRID.MAX_COLUMNS,
  );
}

export function sanitizeSettings(value: unknown): DashboardSettings {
  const settings = isRecord(value) ? value : {};
  const dashboardView = settings.dashboardView === 'sites'
    ? APP_CONFIG.DEFAULTS.settings.dashboardView
    : optionFrom(settings.dashboardView, ['favorites', 'bookmarks', 'folders'], APP_CONFIG.DEFAULTS.settings.dashboardView);

  return {
    ...APP_CONFIG.DEFAULTS.settings,
    dashboardView,
    wallpaperId: typeof settings.wallpaperId === 'string' ? settings.wallpaperId : APP_CONFIG.DEFAULTS.settings.wallpaperId,
    wallpaperUrl: typeof settings.wallpaperUrl === 'string' ? settings.wallpaperUrl : APP_CONFIG.DEFAULTS.settings.wallpaperUrl,
    clockFormat: optionFrom(settings.clockFormat, ['12h', '24h'], APP_CONFIG.DEFAULTS.settings.clockFormat),
    showGreeting: typeof settings.showGreeting === 'boolean' ? settings.showGreeting : APP_CONFIG.DEFAULTS.settings.showGreeting,
    showClock: typeof settings.showClock === 'boolean' ? settings.showClock : APP_CONFIG.DEFAULTS.settings.showClock,
    showSearch: typeof settings.showSearch === 'boolean' ? settings.showSearch : APP_CONFIG.DEFAULTS.settings.showSearch,
    googleAutocomplete: typeof settings.googleAutocomplete === 'boolean' ? settings.googleAutocomplete : APP_CONFIG.DEFAULTS.settings.googleAutocomplete,
    userName: typeof settings.userName === 'string' ? settings.userName : APP_CONFIG.DEFAULTS.settings.userName,
    gridRows: clampGridRows(settings.gridRows),
    gridColumns: clampGridColumns(settings.gridColumns),
    cardDensity: optionFrom(settings.cardDensity, ['comfortable', 'compact'], APP_CONFIG.DEFAULTS.settings.cardDensity),
    defaultSearchEngine: optionFrom(
      settings.defaultSearchEngine,
      ['google', 'bing', 'duckduckgo', 'brave'],
      APP_CONFIG.DEFAULTS.settings.defaultSearchEngine,
    ),
  };
}

export function getExportableSettings(settings: DashboardSettings): DashboardSettings {
  if (settings.wallpaperUrl.length === 0) return settings;

  return {
    ...settings,
    wallpaperId: APP_CONFIG.DEFAULTS.settings.wallpaperId,
    wallpaperUrl: '',
  };
}

export function getSettingsForStorage(settings: DashboardSettings): Omit<DashboardSettings, 'wallpaperUrl'> {
  return {
    dashboardView: settings.dashboardView,
    wallpaperId: settings.wallpaperId,
    clockFormat: settings.clockFormat,
    showGreeting: settings.showGreeting,
    showClock: settings.showClock,
    showSearch: settings.showSearch,
    googleAutocomplete: settings.googleAutocomplete,
    gridRows: settings.gridRows,
    gridColumns: settings.gridColumns,
    cardDensity: settings.cardDensity,
    defaultSearchEngine: settings.defaultSearchEngine,
    userName: settings.userName,
  };
}

export function sanitizeFavoriteLibrary(items: unknown[], groupData: unknown[]): FavoriteLibrary {
  const groups: FavoriteGroup[] = [];
  const groupIds = new Set<string>();
  const names = new Set<string>();
  for (const group of groupData) {
    if (!isRecord(group) || !isString(group.id) || !group.id.trim() || !isString(group.name)) continue;
    const name = group.name.trim();
    const key = name.toLowerCase();
    if (!isFavoriteGroupName(name) || groupIds.has(group.id) || names.has(key)) continue;
    groups.push({ id: group.id, name });
    groupIds.add(group.id);
    names.add(key);
  }

  const favorites: BookmarkItem[] = [];
  const favoriteIds = new Set<string>();
  for (const [index, item] of items.entries()) {
    const favorite = sanitizeFavorite(item, index, groupIds);
    if (!favorite) continue;
    if (favoriteIds.has(favorite.id)) favorite.id = createFavoriteId();
    favoriteIds.add(favorite.id);
    favorites.push(favorite);
  }
  return { items: favorites, groups };
}

export function sanitizeStoredItems(value: unknown[]): BookmarkItem[] {
  return value
    .map(sanitizeStoredItem)
    .filter((item): item is BookmarkItem => item !== undefined);
}

export function normalizeFavoriteUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';

  const withProtocol = /^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withProtocol);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

export function createFavoriteId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `favorite-${crypto.randomUUID()}`;
  }

  return `favorite-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function sanitizeFavorite(value: unknown, fallbackOrder: number, groupIds: ReadonlySet<string>): BookmarkItem | undefined {
  if (!isRecord(value) || typeof value.title !== 'string' || typeof value.url !== 'string') {
    return undefined;
  }

  const title = value.title.trim();
  const url = normalizeFavoriteUrl(value.url);
  if (!title || !url) return undefined;

  return {
    id: typeof value.id === 'string' && value.id.trim() ? value.id : createFavoriteId(),
    title,
    url,
    source: 'favorite',
    favoriteGroupId: isString(value.favoriteGroupId) && groupIds.has(value.favoriteGroupId) ? value.favoriteGroupId : undefined,
    dateAdded: typeof value.dateAdded === 'number' ? value.dateAdded : Date.now(),
    order: typeof value.order === 'number' ? value.order : fallbackOrder,
    favicon: typeof value.favicon === 'string' ? value.favicon : undefined,
  };
}

function sanitizeStoredItem(value: unknown): BookmarkItem | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.title !== 'string' || typeof value.url !== 'string') {
    return undefined;
  }

  const source = value.source === 'favorite' ? 'favorite' : 'bookmark';
  const url = normalizeFavoriteUrl(value.url);
  if (!url) return undefined;

  return {
    id: value.id,
    title: value.title.trim() || url,
    url,
    source,
    favicon: typeof value.favicon === 'string' ? value.favicon : undefined,
    pinned: typeof value.pinned === 'boolean' ? value.pinned : undefined,
    folderId: typeof value.folderId === 'string' ? value.folderId : undefined,
    folderPath: isString(value.folderPath) ? value.folderPath : isString(value.folderTitle) ? value.folderTitle : undefined,
    dateAdded: typeof value.dateAdded === 'number' ? value.dateAdded : undefined,
    order: typeof value.order === 'number' ? value.order : undefined,
  };
}

function optionFrom<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'string' && options.includes(value as T) ? (value as T) : fallback;
}

function clampGridDimension(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const dimension = typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : fallback;
  return Math.min(maximum, Math.max(minimum, dimension));
}
