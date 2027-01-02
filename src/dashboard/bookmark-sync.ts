import { state } from '../core/state';
import { bookmarkService } from '../services/bookmarks';
import { removeRecentlyOpened } from '../services/recently-opened';
import type { BookmarkItem, Folder } from '../types';
import { getFolderIndex, getFolderTrail } from '../utils/bookmark-folders';
import { debounce } from '../utils/debounce';
import type { Unsubscribe } from './types';

/** Bookmark events often arrive in bursts (moving a folder, an undo), so wait for them to settle. */
const RELOAD_DELAY_MS = 150;

/**
 * Keeps the dashboard in step with the browser's bookmarks. Changes made in
 * Chrome's bookmark manager, another tab or another extension show up
 * without reloading the page.
 */
export function syncBrowserBookmarks(initialBookmarks: Promise<void>): Unsubscribe {
  let latestReload = 0;
  let dirty = false;

  const reload = async (): Promise<void> => {
    const reloadId = latestReload;

    try {
      // An event may arrive during startup. Apply the initial snapshot first.
      await initialBookmarks;
      if (reloadId !== latestReload || document.hidden || !dirty) return;
      dirty = false;
      const { bookmarks, folders } = await bookmarkService.readBrowserBookmarks();
      // A newer reload has started; let that one apply its fresher result.
      if (reloadId !== latestReload) return;
      applyBrowserBookmarks(bookmarks, folders);
    } catch (error) {
      console.error('Failed to reload browser bookmarks.', error);
    }
  };

  const scheduleReload = debounce(() => void reload(), RELOAD_DELAY_MS);
  const stopWatching = bookmarkService.watchBookmarks(() => {
    latestReload++;
    dirty = true;
    if (!document.hidden) scheduleReload();
  });

  // A background tab only needs the latest tree when the user returns.
  const onVisibilityChange = () => {
    scheduleReload.cancel();
    if (!document.hidden && dirty) void reload();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    latestReload++;
    document.removeEventListener('visibilitychange', onVisibilityChange);
    stopWatching();
    scheduleReload.cancel();
  };
}

function applyBrowserBookmarks(
  bookmarks: BookmarkItem[],
  folders: Folder[],
): void {
  // Track only IDs that need checking, even for a very large bookmark tree.
  const pins = state.get('pinnedIds');
  const recent = state.get('recentlyOpened').items;
  const missing = new Set(pins);
  for (const item of recent) {
    if (item.source === 'bookmark') missing.add(item.id);
  }
  for (let i = 0; missing.size && i < bookmarks.length; i++) {
    missing.delete(bookmarks[i].id);
  }

  // Favorites can keep a pin alive, but never a deleted browser visit.
  const removedRecent = recent.filter((item) => item.source === 'bookmark' && missing.has(item.id));
  if (missing.size && pins.length) {
    for (const favorite of state.get('favoriteLibrary').items) missing.delete(favorite.id);
    const keptPins = pins.filter((id) => !missing.has(id));
    if (keptPins.length !== pins.length) state.set('pinnedIds', keptPins);
  }
  removeRecentlyOpened(removedRecent.map((item) => item.id));

  // If Chrome removed the open folder, return to the nearest surviving ancestor.
  const activeFolderId = state.get('activeFolderId');
  if (activeFolderId && !folders.some((folder) => folder.id === activeFolderId)) {
    const existing = new Set(folders.map((folder) => folder.id));
    const previous = getFolderTrail(getFolderIndex(state.get('folders')).byId, activeFolderId);
    const ancestor = previous.reverse().find((folder) => existing.has(folder.id));
    state.set('activeFolderId', ancestor?.id ?? '');
  }
  state.set('bookmarks', bookmarks);
  state.set('folders', folders);
}
