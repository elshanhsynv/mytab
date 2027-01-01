import type { AppState, BookmarkItem, Folder } from '../types';
import { bookmarkService } from '../services/bookmarks';
import { getFolderIndex, getFolderTrail } from '../utils/bookmark-folders';
import { clampGridColumns, clampGridRows } from '../utils/dashboard-data';

/**
 * Width breakpoints of the launcher grid (`gridClass` in
 * components/folder-view.ts): 3 columns, 5 from Tailwind's `sm`, and the
 * chosen count from `lg`. Keep the two in step.
 */
export const GRID_BREAKPOINTS = ['(min-width: 40rem)', '(min-width: 64rem)'] as const;

/** How many columns the launcher grid shows at the current window width. */
export function getVisibleColumns(columns: number): number {
  if (window.matchMedia(GRID_BREAKPOINTS[1]).matches) return clampGridColumns(columns);
  if (window.matchMedia(GRID_BREAKPOINTS[0]).matches) return 5;
  return 3;
}

/**
 * Tiles per page: the chosen rows times the columns actually on screen, so a
 * narrower window shows the same number of rows instead of overflowing.
 */
export function getGridPageSize(rows: number, columns: number): number {
  return clampGridRows(rows) * getVisibleColumns(columns);
}

export function getFolderContents({ folders, bookmarks, activeFolderId, searchQuery }: Readonly<AppState>) {
  const { byId, children } = getFolderIndex(folders);
  const trail = getFolderTrail(byId, activeFolderId);
  const active = trail.at(-1);
  let childFolders = children.get(active?.id) ?? [];
  let links = active?.items ?? bookmarks.filter((bookmark) => bookmark.folderId === undefined);
  const query = searchQuery.trim().toLowerCase();

  if (query) {
    // Keep a branch visible when its path or anything below it matches.
    const visible = new Set<string>();
    const showBranch = (id: string | undefined) => {
      while (id !== undefined && !visible.has(id)) {
        visible.add(id);
        id = byId.get(id)?.parentId;
      }
    };
    for (const folder of folders) {
      if (folder.path.toLowerCase().includes(query)) showBranch(folder.id);
    }
    for (const bookmark of bookmarkService.search(bookmarks, query)) showBranch(bookmark.folderId);

    childFolders = childFolders.filter((folder) => visible.has(folder.id));
    links = bookmarkService.search(links, query);
  }

  return {
    trail,
    children,
    entries: [...childFolders, ...links].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  };
}

// Edits and sync replace these arrays. Keep the sorted references only for
// the lifetime of the source list, even if the user switches views.
const bookmarkOrder = new WeakMap<BookmarkItem[], {
  folders: Folder[];
  pinnedIds: string[];
  sorted: BookmarkItem[];
}>();

export function getSortedBookmarks({ bookmarks, folders, pinnedIds }: Readonly<AppState>): BookmarkItem[] {
  const cached = bookmarkOrder.get(bookmarks);
  if (cached && cached.folders === folders && cached.pinnedIds === pinnedIds) return cached.sorted;

  const sorted = !pinnedIds.length && inFolderOrder(bookmarks, folders)
    ? bookmarks
    : sortLauncherItems(bookmarks, pinnedIds, folders);
  bookmarkOrder.set(bookmarks, { folders, pinnedIds, sorted });
  return sorted;
}

// A fresh browser read already follows folder order. Local edits can append
// a bookmark or change its order without moving it, so check both before
// skipping the sort. Loose bookmarks also take the normal sort path.
function inFolderOrder(bookmarks: BookmarkItem[], folders: Folder[]): boolean {
  let index = 0;
  for (const folder of folders) {
    let previous = -Infinity;
    for (const item of folder.items) {
      const order = item.order ?? 0;
      if (item !== bookmarks[index++] || item.folderId !== folder.id || order < previous) return false;
      previous = order;
    }
  }
  return index === bookmarks.length;
}

/**
 * Pinned first, then favorites before bookmarks. Bookmarks from several
 * folders are kept together folder by folder, in `folders` order, so the
 * grid follows Chrome's own bookmark order instead of interleaving folders
 * (an item's `order` is only its position inside its own folder).
 */
export function sortLauncherItems(
  bookmarks: BookmarkItem[],
  pinnedIds: string[],
  folders: readonly Pick<Folder, 'id'>[] = [],
): BookmarkItem[] {
  const pinned = new Set(pinnedIds);
  const folderRank = new Map(folders.map((folder, index) => [folder.id, index]));
  // Bookmarks outside any folder come first; unknown folders last.
  const rankOf = (item: BookmarkItem) =>
    item.folderId === undefined ? -1 : (folderRank.get(item.folderId) ?? folders.length);

  return [...bookmarks].sort((a, b) => {
    const pinWeight = Number(pinned.has(b.id)) - Number(pinned.has(a.id));
    if (pinWeight !== 0) return pinWeight;
    if (a.source !== b.source) return a.source === 'favorite' ? -1 : 1;
    const folderWeight = rankOf(a) - rankOf(b);
    if (folderWeight !== 0) return folderWeight;
    return (a.order ?? 0) - (b.order ?? 0);
  });
}

export function withPinnedFlags(bookmarks: BookmarkItem[], pinnedIds: string[]): BookmarkItem[] {
  const pinned = new Set(pinnedIds);
  return bookmarks.map((bookmark) => ({ ...bookmark, pinned: pinned.has(bookmark.id) }));
}
