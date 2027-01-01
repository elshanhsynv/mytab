import { APP_CONFIG } from "../config";
import { state } from "../core/state";
import {
  showFavoriteModal,
  type FavoriteFormValues,
} from "../components/favorite-modal";
import { bookmarkService } from "../services/bookmarks";
import type { AppState, BookmarkItem, Folder } from "../types";
import { getFolderIndex } from "../utils/bookmark-folders";
import {
  createFavoriteId,
  getExportableSettings,
  isRecord,
  isString,
  normalizeFavoriteUrl,
  sanitizeFavorites,
  sanitizeSettings,
  sanitizeStoredItems,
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
        window.open(bookmark.url, "_blank", "noopener,noreferrer");
        return;
      case "pin":
        togglePinned(bookmark.id);
        return;
      case "add-to-favorites":
        addBookmarkToFavorites(bookmark);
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
  const bookmark = state.get("favorites").find(matches) ?? state.get("bookmarks").find(matches);
  if (!bookmark) return undefined;
  return { ...bookmark, pinned: state.get("pinnedIds").includes(bookmark.id) };
}

export function addRecent(bookmark: BookmarkItem): void {
  const recent = [
    bookmark,
    ...state.get("recentlyVisited").filter((item) => item.id !== bookmark.id),
  ];
  state.set("recentlyVisited", recent.slice(0, APP_CONFIG.RECENT.MAX_ITEMS));
}

export function addFavorite(values: FavoriteFormValues): void {
  const title = values.title.trim();
  const url = normalizeFavoriteUrl(values.url);
  if (!title || !url) {
    showToast("Enter a valid favorite");
    return;
  }

  const favorites = state.get("favorites");
  state.set("favorites", [...favorites, createFavorite(title, url, favorites.length)]);
  showToast("Favorite added");
}

function createFavorite(title: string, url: string, order: number): BookmarkItem {
  return {
    id: createFavoriteId(),
    title,
    url,
    source: "favorite",
    dateAdded: Date.now(),
    order,
  };
}

/** Copies a browser bookmark into favorites; the bookmark itself stays. */
function addBookmarkToFavorites(bookmark: BookmarkItem): void {
  if (!normalizeFavoriteUrl(bookmark.url)) {
    showToast("Only web addresses can be favorites");
    return;
  }

  showToast(addBookmarksToFavorites([bookmark]) ? "Favorite added" : "Already in favorites");
}

export function addBookmarksToFavorites(bookmarks: readonly BookmarkItem[]): number {
  const favorites = state.get("favorites");
  const urls = new Set(favorites.map((favorite) => normalizeFavoriteUrl(favorite.url)));
  const additions: BookmarkItem[] = [];
  for (const bookmark of bookmarks) {
    const url = normalizeFavoriteUrl(bookmark.url);
    if (!url || urls.has(url)) continue;
    urls.add(url);
    additions.push(createFavorite(bookmark.title.trim() || url, url, favorites.length + additions.length));
  }

  if (additions.length > 0) state.set("favorites", [...favorites, ...additions]);
  return additions.length;
}

export function updateFavorite(id: string, values: FavoriteFormValues): void {
  const title = values.title.trim();
  const url = normalizeFavoriteUrl(values.url);
  if (!title || !url) {
    showToast("Enter a valid favorite");
    return;
  }

  const next = state.get("favorites").map((favorite) => {
    if (favorite.id !== id) return favorite;

    return {
      ...favorite,
      title,
      url,
    };
  });

  state.set("favorites", next);
  showToast("Favorite updated");
}

export function reorderBookmarks(sourceId: string, targetId: string): void {
  if (isFavoriteId(sourceId) && isFavoriteId(targetId)) {
    reorderFavorites(sourceId, targetId);
    return;
  }

  void reorderBrowserBookmark(sourceId, targetId);
}

export function exportSettings(): void {
  const payload: Pick<
    AppState,
    "settings" | "favorites" | "pinnedIds" | "recentlyVisited"
  > = {
    settings: getExportableSettings(state.get("settings")),
    favorites: state.get("favorites"),
    pinnedIds: state.get("pinnedIds"),
    recentlyVisited: state.get("recentlyVisited"),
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

  if (isRecord(data.settings))
    state.set("settings", sanitizeSettings(data.settings));
  if (Array.isArray(data.favorites))
    state.set("favorites", sanitizeFavorites(data.favorites));
  if (Array.isArray(data.pinnedIds))
    state.set("pinnedIds", data.pinnedIds.filter(isString));
  if (Array.isArray(data.recentlyVisited))
    state.set("recentlyVisited", sanitizeStoredItems(data.recentlyVisited));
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
  const recentIndex = state
    .get("recentlyVisited")
    .findIndex((item) => item.id === bookmark.id);

  if (bookmark.source === "favorite") {
    const index = state
      .get("favorites")
      .findIndex((favorite) => favorite.id === bookmark.id);
    const favorite = state.get("favorites")[index];
    if (!favorite) return;

    removeFavorite(bookmark.id);
    showToast("Favorite removed", {
      action: {
        label: "Undo",
        onClick: () => {
          state.set("favorites", insertAt(state.get("favorites"), index, favorite));
          restoreExtras(favorite, wasPinned, recentIndex);
          showToast("Favorite restored");
        },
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
      onClick: () => void restoreBookmark(original, wasPinned, recentIndex),
    },
  });
}

/**
 * Chrome can't undo a removal, so the bookmark is created again in the same
 * folder and position. It gets a new ID, so its pin and recent visit move
 * over to that ID.
 */
async function restoreBookmark(
  original: BookmarkItem,
  wasPinned: boolean,
  recentIndex: number,
): Promise<void> {
  try {
    const id = await bookmarkService.createBookmark(original);
    const restored = { ...original, id };
    insertBookmark(restored);
    restoreExtras(restored, wasPinned, recentIndex);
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
  recentIndex: number,
): void {
  if (wasPinned && !state.get("pinnedIds").includes(item.id)) {
    state.set("pinnedIds", [...state.get("pinnedIds"), item.id]);
  }

  const recent = state.get("recentlyVisited");
  if (recentIndex >= 0 && !recent.some((entry) => entry.id === item.id)) {
    state.set(
      "recentlyVisited",
      insertAt(recent, recentIndex, { ...item, pinned: undefined }).slice(
        0,
        APP_CONFIG.RECENT.MAX_ITEMS,
      ),
    );
  }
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

function removeFavorite(id: string): void {
  state.set(
    "favorites",
    state.get("favorites").filter((favorite) => favorite.id !== id),
  );
  state.set(
    "pinnedIds",
    state.get("pinnedIds").filter((pinnedId) => pinnedId !== id),
  );
  state.set(
    "recentlyVisited",
    state.get("recentlyVisited").filter((item) => item.id !== id),
  );
}

function removeBookmark(id: string): void {
  const bookmark = state.get("bookmarks").find((item) => item.id === id);
  if (bookmark) detachBookmark(bookmark);
  state.set(
    "pinnedIds",
    state.get("pinnedIds").filter((pinnedId) => pinnedId !== id),
  );
  state.set(
    "recentlyVisited",
    state.get("recentlyVisited").filter((item) => item.id !== id),
  );
}

function reorderFavorites(sourceId: string, targetId: string): void {
  const favorites = [...state.get("favorites")];
  const from = favorites.findIndex((favorite) => favorite.id === sourceId);
  const to = favorites.findIndex((favorite) => favorite.id === targetId);
  if (from < 0 || to < 0) return;

  const [moved] = favorites.splice(from, 1);
  if (!moved) return;

  favorites.splice(to, 0, moved);
  state.set(
    "favorites",
    favorites.map((favorite, order) => ({ ...favorite, order })),
  );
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
  return state.get("favorites").some((favorite) => favorite.id === id);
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
