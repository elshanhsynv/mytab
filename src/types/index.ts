import type { SearchEngineId } from "../config";

export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  source: 'bookmark' | 'favorite';
  favicon?: string;
  pinned?: boolean;
  folderId?: string;
  folderPath?: string;
  favoriteGroupId?: string;
  dateAdded?: number;
  order?: number;
}

export interface Folder {
  id: string;
  title: string;
  parentId?: string;
  path: string;
  items: BookmarkItem[];
  collapsed?: boolean;
  order?: number;
}

export interface DashboardSettings {
  dashboardView: 'favorites' | 'bookmarks' | 'folders';
  wallpaperId: string;
  wallpaperUrl: string;
  clockFormat: '12h' | '24h';
  showGreeting: boolean;
  showClock: boolean;
  showSearch: boolean;
  googleAutocomplete: boolean;
  gridRows: number;
  gridColumns: number;
  cardDensity: 'comfortable' | 'compact';
  defaultSearchEngine: SearchEngineId;
  userName: string;
}

export interface RecentlyOpened {
  enabled: boolean;
  generation: string;
  items: BookmarkItem[];
}

export interface FavoriteGroup {
  id: string;
  name: string;
}

export interface FavoriteLibrary {
  items: BookmarkItem[];
  groups: FavoriteGroup[];
}

export interface AppState {
  bookmarks: BookmarkItem[];
  favoriteLibrary: FavoriteLibrary;
  activeFavoriteGroupId: string;
  folders: Folder[];
  pinnedIds: string[];
  searchQuery: string;
  activeFolderId: string;
  settings: DashboardSettings;
  recentlyOpened: RecentlyOpened;
}

export type StateKey = keyof AppState;
export type StateListener<K extends StateKey = StateKey> = (value: AppState[K], prev: AppState[K]) => void;
