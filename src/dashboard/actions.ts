import { state } from "../core/state";
import {
  showFavoriteModal,
  type FavoriteFormValues,
} from "../components/favorite-modal";
import { bookmarkService } from "../services/bookmarks";
import { requireFavoriteGroup, updateFavorites } from "../services/favorites";
import { getRecentPosition, recordRecentlyOpened, removeRecentlyOpened, restoreRecentlyOpened, type RecentPosition } from "../services/recently-opened";
import type { BookmarkItem, Folder } from "../types";
import { getFolderIndex } from "../utils/bookmark-folders";
import { getFavoriteGroup } from "../utils/favorite-groups";
import {
  createFavoriteId,
  getExportableSettings,
  isRecord,
  isString,
  normalizeFavoriteUrl,
  sanitizeFavoriteLibrary,
  sanitizeSettings,
} from "../utils/dashboard-data";
import { showToast } from "./toast";
import type { ContextAction } from "./types";
import { CONTEXT_ACTIONS } from "./types";

export async function handleContextAction(
  action: ContextAction,
  bookmark: BookmarkItem,
): Promise<void> {
  if (!isContextAction(action)) return;

  try {
    switch (action) {
      case "open-new-tab":
        void recordRecentlyOpened(bookmark);
        window.open(bookmark.url, "_blank", "noopener,noreferrer");
        return;
      case "pin":
        togglePinned(bookmark.id);
        return;
      case "add-to-favorites":
        await addBookmarkToFavorites(bookmark);
        return;
      case "copy":
        await copyText(bookmark.url);
        showToast("URL copied");
        return;
      case "edit":
        await editDashboardItem(bookmark);
        return;
      case "delete":
        await deleteDashboardItem(bookmark);
    }
  } catch (error) {
    console.error(`Failed to ${action} dashboard item.`, error);
    showToast("Action failed");
  }
}

export function findDashboardItem(id: string): BookmarkItem | undefined {
  const matches = (item: BookmarkItem) => item.id === id;
  const bookmark = state.get("favoriteLibrary").items.find(matches) ?? state.get("bookmarks").find(matches);
  if (!bookmark) return undefined;
  return { ...bookmark, pinned: state.get("pinnedIds").includes(bookmark.id) };
}

export async function addFavorite(values: FavoriteFormValues): Promise<void> {
  const title = values.title.trim();
  const url = normalizeFavoriteUrl(values.url);
  if (!title || !url) {
    showToast("Enter a valid favorite");
    return;
  }

  const { favoriteGroupId } = values;
  await updateFavorites((library) => {
    requireFavoriteGroup(library, favoriteGroupId);
    return { ...library, items: [...library.items, createFavorite(title, url, library.items.length, favoriteGroupId)] };
  });
  showToast("Favorite added");
}

function createFavorite(title: string, url: string, order: number, favoriteGroupId?: string): BookmarkItem {
  return {
    id: createFavoriteId(),
    title,
    url,
    source: "favorite",
    dateAdded: Date.now(),
    order,
    favoriteGroupId,
  };
}

/** Copies a browser bookmark into favorites; the bookmark itself stays. */
async function addBookmarkToFavorites(bookmark: BookmarkItem): Promise<void> {
  if (!normalizeFavoriteUrl(bookmark.url)) {
    showToast("Only web addresses can be favorites");
    return;
  }

  showToast(await addBookmarksToFavorites([bookmark]) ? "Favorite added" : "Already in favorites");
}

export async function addBookmarksToFavorites(bookmarks: readonly BookmarkItem[], groupId?: string): Promise<number> {
  let count = 0;
  await updateFavorites((library) => {
    requireFavoriteGroup(library, groupId);
    const urls = new Set(library.items.map((favorite) => favorite.url));
    const additions: BookmarkItem[] = [];
    for (const bookmark of bookmarks) {
      const url = normalizeFavoriteUrl(bookmark.url);
      if (!url || urls.has(url)) continue;
      urls.add(url);
      additions.push(createFavorite(bookmark.title.trim() || url, url, library.items.length + additions.length, groupId));
    }
    count = additions.length;
    return count ? { ...library, items: [...library.items, ...additions] } : library;
  });
  return count;
}

export async function updateFavorite(id: string, values: FavoriteFormValues): Promise<void> {
  const title = values.title.trim();
  const url = normalizeFavoriteUrl(values.url);
  if (!title || !url) {
    showToast("Enter a valid favorite");
    return;
  }

  const { favoriteGroupId } = values;
  await updateFavorites((library) => {
    requireFavoriteGroup(library, favoriteGroupId);
    if (!library.items.some((favorite) => favorite.id === id)) throw new Error("This favorite no longer exists.");
    const items = library.items.map((favorite) => favorite.id === id
      ? { ...favorite, title, url, favoriteGroupId }
      : favorite);
    return { ...library, items };
  });
  showToast("Favorite updated");
}

export function reorderBookmarks(sourceId: string, targetId: string): void {
  if (isFavoriteId(sourceId) && isFavoriteId(targetId)) {
    void reorderFavorites(sourceId, targetId);
    return;
  }

  void reorderBrowserBookmark(sourceId, targetId);
}

export function exportSettings(): void {
  const library = state.get("favoriteLibrary");
  const payload = {
    settings: getExportableSettings(state.get("settings")),
    favorites: library.items,
    favoriteGroups: library.groups,
    pinnedIds: state.get("pinnedIds"),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "my-tab-settings.json";
  link.click();
  URL.revokeObjectURL(link.href);
}

export async function importSettings(file: File): Promise<void> {
  let data: unknown;

  try {
    data = JSON.parse(await file.text());
  } catch (error) {
    console.error("Invalid settings import file.", error);
    showToast("Invalid settings file");
    return;
  }

  if (!isRecord(data)) return;
  const { favorites, favoriteGroups } = data;
  if (Array.isArray(favorites) || Array.isArray(favoriteGroups)) {
    await updateFavorites((library) => sanitizeFavoriteLibrary(
      Array.isArray(favorites) ? favorites : library.items,
      Array.isArray(favoriteGroups) ? favoriteGroups : library.groups,
    ));
  }

  if (isRecord(data.settings))
    state.set("settings", sanitizeSettings(data.settings));
  if (Array.isArray(data.pinnedIds))
    state.set("pinnedIds", data.pinnedIds.filter(isString));
  showToast("Settings imported");
}

function togglePinned(id: string): void {
  const pinned = state.get("pinnedIds");
  state.set(
    "pinnedIds",
    pinned.includes(id)
      ? pinned.filter((pinnedId) => pinnedId !== id)
      : [...pinned, id],
  );
}

async function editDashboardItem(bookmark: BookmarkItem): Promise<void> {
  if (bookmark.source === "favorite") {
    showFavoriteModal({
      favorite: bookmark,
      favoriteGroups: state.get("favoriteLibrary").groups,
      onSave: (favorite) => updateFavorite(bookmark.id, favorite),
    });
    return;
  }

  showFavoriteModal({
    favorite: bookmark,
    kind: "bookmark",
    folders: state.get("folders").map(({ id, path }) => ({ id, title: path })),
    // Errors are shown inside the form, which stays open so the user can retry.
    onSave: async ({ title, url, folderId }) => {
      const updated = await bookmarkService.updateBookmark(bookmark, {
        title,
        url,
      });
      replaceBookmark(updated);

      if (folderId && folderId !== bookmark.folderId) {
        const index = await bookmarkService.moveBookmarkToFolder(
          bookmark.id,
          folderId,
        );
        moveBookmarkLocally(updated, folderId, index);
        showToast("Bookmark moved");
        return;
      }

      showToast("Bookmark updated");
    },
  });
}

/** Creates a browser bookmark at the end of a folder. */
export async function addBookmarkToFolder(
  folderId: string,
  { title, url }: FavoriteFormValues,
): Promise<void> {
  const folder = state.get("folders").find((item) => item.id === folderId);
  if (!folder) throw new Error("The folder no longer exists.");

  const id = await bookmarkService.createBookmark({ folderId, title, url });
  insertBookmark({
    id,
    title,
    url,
    source: "bookmark",
    folderId,
    folderPath: folder.path,
    dateAdded: Date.now(),
    order: nextOrder(folderId),
  });
  showToast("Bookmark added");
}

/** Creates an empty bookmark folder and opens it, ready for bookmarks. */
export async function createBookmarkFolder(title: string, destinationId?: string): Promise<void> {
  const { id, parentId, order } = await bookmarkService.createFolder(title, destinationId);
  const folders = state.get("folders");

  // The live bookmark sync may have added it already.
  if (!folders.some((folder) => folder.id === id)) {
    const parent = parentId ? getFolderIndex(folders).byId.get(parentId) : undefined;
    state.set("folders", [
      ...folders,
      {
        id,
        title,
        parentId,
        path: parent ? `${parent.path} / ${title}` : title,
        items: [],
        order: order ?? nextOrder(parentId),
      },
    ]);
  }
  state.set("activeFolderId", id);
  showToast("Folder created");
}

/**
 * Moves a bookmark to the end of another folder in local state, closing the
 * gap it leaves the way Chrome does. `index` is its new position when the
 * browser reported one.
 */
function moveBookmarkLocally(
  item: BookmarkItem,
  folderId: string,
  index: number | undefined,
): void {
  const target = state.get("folders").find((folder) => folder.id === folderId);
  const current = state.get("bookmarks").find((bookmark) => bookmark.id === item.id);
  if (!target || !current || current.folderId === folderId) return;

  detachBookmark(current);
  insertBookmark({
    ...current,
    folderId,
    folderPath: target.path,
    order: index ?? nextOrder(folderId),
  });
}

/** The position after the last link or subfolder. */
function nextOrder(parentId: string | undefined): number {
  const { byId, children } = getFolderIndex(state.get("folders"));
  const links = parentId === undefined
    ? state.get("bookmarks").filter((bookmark) => bookmark.folderId === undefined)
    : byId.get(parentId)?.items ?? [];
  let next = 0;
  for (const item of links) next = Math.max(next, (item.order ?? -1) + 1);
  for (const folder of children.get(parentId) ?? []) next = Math.max(next, (folder.order ?? -1) + 1);
  return next;
}

/**
 * Deletes right away and offers Undo in a toast, instead of asking first.
 */
async function deleteDashboardItem(bookmark: BookmarkItem): Promise<void> {
  const wasPinned = state.get("pinnedIds").includes(bookmark.id);
  const recentPosition = getRecentPosition(bookmark.id);

  if (bookmark.source === "favorite") {
    let removed: { item: BookmarkItem; index: number } | undefined;
    await updateFavorites((library) => {
      const index = library.items.findIndex((favorite) => favorite.id === bookmark.id);
      if (index < 0) return library;
      removed = { item: library.items[index], index };
      return { ...library, items: library.items.filter((favorite) => favorite.id !== bookmark.id) };
    });
    if (!removed) return;

    const { item, index } = removed;
    removeItemMetadata(bookmark.id);
    showToast("Favorite removed", {
      action: {
        label: "Undo",
        onClick: () => void restoreFavorite(item, index, wasPinned, recentPosition),
      },
    });
    return;
  }

  const original = state.get("bookmarks").find((item) => item.id === bookmark.id);
  if (!original) return;

  await bookmarkService.removeBookmark(bookmark.id);
  removeBookmark(bookmark.id);
  showToast("Bookmark removed", {
    action: {
      label: "Undo",
      onClick: () => void restoreBookmark(original, wasPinned, recentPosition),
    },
  });
}

async function restoreFavorite(
  item: BookmarkItem,
  index: number,
  wasPinned: boolean,
  recentPosition: RecentPosition | undefined,
): Promise<void> {
  try {
    await updateFavorites((library) => {
      if (library.items.some((favorite) => favorite.id === item.id)) return library;
      const favoriteGroupId = getFavoriteGroup(library.groups, item.favoriteGroupId)?.id;
      return { ...library, items: insertAt(library.items, index, { ...item, favoriteGroupId }) };
    });
    restoreExtras(item, wasPinned, recentPosition);
    showToast("Favorite restored");
  } catch (error) {
    console.error("Failed to restore favorite.", error);
    showToast("Couldn't restore favorite");
  }
}

/**
 * Chrome can't undo a removal, so the bookmark is created again in the same
 * folder and position. It gets a new ID, so its pin and recent visit move
 * over to that ID.
 */
async function restoreBookmark(
  original: BookmarkItem,
  wasPinned: boolean,
  recentPosition: RecentPosition | undefined,
): Promise<void> {
  try {
    const id = await bookmarkService.createBookmark(original);
    const restored = { ...original, id };
    insertBookmark(restored);
    restoreExtras(restored, wasPinned, recentPosition);
    showToast("Bookmark restored");
  } catch (error) {
    console.error("Failed to restore bookmark.", error);
    showToast("Couldn't restore bookmark");
  }
}

/** Puts a restored item's pin and recent visit back. */
function restoreExtras(
  item: BookmarkItem,
  wasPinned: boolean,
  recentPosition: RecentPosition | undefined,
): void {
  if (wasPinned && !state.get("pinnedIds").includes(item.id)) {
    state.set("pinnedIds", [...state.get("pinnedIds"), item.id]);
  }

  if (recentPosition) restoreRecentlyOpened(item, recentPosition);
}

/**
 * Adds a bookmark back to its folder at its `order`, moving later siblings
 * down one place, the same way Chrome does when it is created there.
 */
function insertBookmark(item: BookmarkItem): void {
  const bookmarks = state.get("bookmarks");
  if (bookmarks.some((bookmark) => bookmark.id === item.id)) return;

  const position = item.order ?? 0;
  const shift = (order: number) => order >= position ? order + 1 : order;
  const move = (bookmark: BookmarkItem) =>
    bookmark.folderId === item.folderId ? withOrder(bookmark, shift) : bookmark;
  state.set("bookmarks", [...bookmarks.map(move), item]);
  state.set(
    "folders",
    state.get("folders").map((folder) => {
      if (folder.id === item.folderId) {
        const items = [...folder.items.map(move), item].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        return { ...folder, items };
      }
      return folder.parentId === item.folderId ? withOrder(folder, shift) : folder;
    }),
  );
}

function detachBookmark(item: BookmarkItem): void {
  const shift = (order: number) => item.order !== undefined && order > item.order ? order - 1 : order;
  const move = (bookmark: BookmarkItem) =>
    bookmark.folderId === item.folderId ? withOrder(bookmark, shift) : bookmark;
  const withoutItem = (bookmark: BookmarkItem) => bookmark.id !== item.id;

  state.set("bookmarks", state.get("bookmarks").filter(withoutItem).map(move));
  state.set("folders", state.get("folders").map((folder) => {
    if (folder.id === item.folderId) return { ...folder, items: folder.items.filter(withoutItem).map(move) };
    return folder.parentId === item.folderId ? withOrder(folder, shift) : folder;
  }));
}

function withOrder<T extends Pick<Folder, "order">>(item: T, adjust: (order: number) => number): T {
  if (item.order === undefined) return item;
  const order = adjust(item.order);
  return order === item.order ? item : { ...item, order };
}

function insertAt<T>(items: readonly T[], index: number, item: T): T[] {
  const next = [...items];
  next.splice(Math.min(Math.max(index, 0), next.length), 0, item);
  return next;
}

function replaceBookmark(updated: BookmarkItem): void {
  state.set(
    "bookmarks",
    state
      .get("bookmarks")
      .map((bookmark) => (bookmark.id === updated.id ? updated : bookmark)),
  );
  state.set(
    "folders",
    state.get("folders").map((folder) => ({
      ...folder,
      items: folder.items.map((bookmark) =>
        bookmark.id === updated.id ? updated : bookmark,
      ),
    })),
  );
}

function removeItemMetadata(id: string): void {
  state.set(
    "pinnedIds",
    state.get("pinnedIds").filter((pinnedId) => pinnedId !== id),
  );
  removeRecentlyOpened([id]);
}

function removeBookmark(id: string): void {
  const bookmark = state.get("bookmarks").find((item) => item.id === id);
  if (bookmark) detachBookmark(bookmark);
  removeItemMetadata(id);
}

async function reorderFavorites(sourceId: string, targetId: string): Promise<void> {
  try {
    await updateFavorites((library) => {
      const from = library.items.findIndex((favorite) => favorite.id === sourceId);
      const to = library.items.findIndex((favorite) => favorite.id === targetId);
      if (from < 0 || to < 0 || from === to) return library;

      const items = [...library.items];
      const [moved] = items.splice(from, 1);
      items.splice(to, 0, moved);
      return { ...library, items: items.map((favorite, order) => ({ ...favorite, order })) };
    });
  } catch (error) {
    console.error("Failed to save favorite order.", error);
    showToast("Couldn't save favorite order");
  }
}

/**
 * Moves a browser bookmark onto the target's position and saves it to
 * Chrome. `order` holds the bookmark's index in its Chrome folder, so the
 * local state is updated the same way Chrome will update it, which keeps the
 * dashboard identical after a reload. If saving fails, the move is undone.
 */
async function reorderBrowserBookmark(
  sourceId: string,
  targetId: string,
): Promise<void> {
  const previousBookmarks = state.get("bookmarks");
  const previousFolders = state.get("folders");
  const source = previousBookmarks.find((bookmark) => bookmark.id === sourceId);
  const target = previousBookmarks.find((bookmark) => bookmark.id === targetId);
  if (!source || !target) return;

  const parentId = source.folderId;
  if (!parentId || parentId !== target.folderId) {
    showToast("Bookmarks can only be reordered within their folder");
    return;
  }

  const from = source.order;
  const to = target.order;
  if (from === undefined || to === undefined || from === to) return;

  const shift = (order: number) => indexAfterMove(order, from, to);
  const move = (item: BookmarkItem): BookmarkItem =>
    item.folderId === parentId ? withOrder(item, shift) : item;

  state.set("bookmarks", previousBookmarks.map(move));
  state.set(
    "folders",
    previousFolders.map((folder) =>
      folder.id === parentId
        ? {
            ...folder,
            items: folder.items
              .map(move)
              .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
          }
        : folder.parentId === parentId ? withOrder(folder, shift) : folder,
    ),
  );

  try {
    await bookmarkService.moveBookmark(sourceId, parentId, from, to);
  } catch (error) {
    console.error("Failed to save bookmark order.", error);
    state.set("bookmarks", previousBookmarks);
    state.set("folders", previousFolders);
    showToast("Couldn't save bookmark order");
  }
}

/** Where an item at `index` ends up when the item at `from` moves to `to`. */
function indexAfterMove(index: number, from: number, to: number): number {
  if (index === from) return to;
  if (from < to && index > from && index <= to) return index - 1;
  if (from > to && index >= to && index < from) return index + 1;
  return index;
}

function isFavoriteId(id: string): boolean {
  return state.get("favoriteLibrary").items.some((favorite) => favorite.id === id);
}

async function copyText(value: string): Promise<void> {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Fall through to the textarea copy path for extension contexts without clipboard permission.
    }
  }

  const input = document.createElement("textarea");
  input.value = value;
  input.setAttribute("readonly", "");
  input.className = "fixed -left-[9999px] top-0";
  document.body.append(input);
  input.select();
  document.execCommand("copy");
  input.remove();
}

function isContextAction(value: unknown): value is ContextAction {
  return (
    typeof value === "string" &&
    (CONTEXT_ACTIONS as readonly string[]).includes(value)
  );
}
