import { showContextMenu } from "../components/context-menu";
import { showFavoriteModal } from "../components/favorite-modal";
import { delegate } from "../core/events";
import { state } from "../core/state";
import { deleteFavoriteGroup, saveFavoriteGroup } from "../services/favorites";
import { clearRecentlyOpened, recordRecentlyOpened, setRecentlyOpenedEnabled } from "../services/recently-opened";
import { getFavoriteGroup } from "../utils/favorite-groups";
import {
  addBookmarkToFolder,
  addBookmarksToFavorites,
  addFavorite,
  createBookmarkFolder,
  exportSettings,
  findDashboardItem,
  handleContextAction,
  importSettings,
  reorderBookmarks,
} from "./actions";
import { bindGridKeyboard } from "./grid-keys";
import { renderSections } from "./render";
import { settingsPreview } from "./settings-preview";
import { showToast } from "./toast";
import type { DashboardView, DragState } from "./types";
import { DASHBOARD_VIEWS } from "./types";

export function bindDashboardEvents(appRoot: HTMLElement, loadBookmarks: () => Promise<void>): void {
  bindModalEvents(appRoot, loadBookmarks);
  bindNavigationEvents(appRoot);
  bindBookmarkEvents(appRoot, createDragState());
  bindKeyboardShortcuts(appRoot);
  bindGridKeyboard(appRoot);
}

function bindModalEvents(appRoot: HTMLElement, loadBookmarks: () => Promise<void>): void {
  delegate(appRoot, '[data-action="add-favorite"]', "click", () => {
    showFavoriteModal({
      favoriteGroups: state.get("favoriteLibrary").groups,
      favoriteGroupId: state.get("activeFavoriteGroupId") || undefined,
      onSave: (favorite) => addFavorite(favorite),
    });
  });

  delegate(appRoot, '[data-action="choose-bookmarks"]', "click", async () => {
    const group = getFavoriteGroup(state.get("favoriteLibrary").groups, state.get("activeFavoriteGroupId"));
    try {
      const { showBookmarkPicker } = await import("../components/bookmark-picker");
      showBookmarkPicker({
        groupName: group?.name,
        load: async () => {
          await loadBookmarks();
          return { bookmarks: state.get("bookmarks"), favorites: state.get("favoriteLibrary").items };
        },
        onAdd: async (bookmarks) => {
          const count = await addBookmarksToFavorites(bookmarks, group?.id);
          showToast(count === 1 ? "Favorite added" : count > 1 ? `${count} favorites added` : "No new favorites to add");
        },
      });
    } catch (error) {
      console.error("Failed to open the bookmark picker.", error);
      showToast("Couldn't open the bookmark picker");
    }
  });

  delegate(appRoot, '[data-action="new-favorite-group"], [data-action="edit-favorite-group"]', "click", async (_event, target) => {
    const isEditing = target.getAttribute("data-action") === "edit-favorite-group";
    const group = isEditing
      ? getFavoriteGroup(state.get("favoriteLibrary").groups, state.get("activeFavoriteGroupId"))
      : undefined;
    if (isEditing && !group) return;

    try {
      const { showFavoriteGroupDialog } = await import("../components/favorite-group-dialog");
      showFavoriteGroupDialog({
        group,
        onSave: async (name) => {
          const id = await saveFavoriteGroup(name, group?.id);
          state.set("activeFavoriteGroupId", id);
          showToast(group ? "Group updated" : "Group created");
        },
        onDelete: async () => {
          if (!group) return;
          await deleteFavoriteGroup(group.id);
          state.set("activeFavoriteGroupId", "");
          showToast("Group deleted");
        },
      });
    } catch (error) {
      console.error("Failed to open the Favorites group dialog.", error);
      showToast("Couldn't open the Favorites group dialog");
    }
  });

  delegate(appRoot, '[data-action="add-bookmark"]', "click", () => {
    const folderId = state.get("activeFolderId");
    if (!folderId) return;

    showFavoriteModal({
      kind: "bookmark",
      onSave: (values) => addBookmarkToFolder(folderId, values),
    });
  });

  delegate(appRoot, '[data-action="new-folder"]', "click", () => {
    const parentId = state.get("activeFolderId") || undefined;
    showFavoriteModal({
      kind: "folder",
      onSave: (values) => createBookmarkFolder(values.title, parentId),
    });
  });

  // Warm the settings chunk as soon as the user heads for the button.
  for (const eventType of ["pointerover", "focusin"]) {
    delegate(appRoot, '[data-action="open-settings"]', eventType, () => {
      void loadSettingsModal().catch(() => undefined);
    });
  }

  delegate(appRoot, '[data-action="open-settings"]', "click", () => {
    void openSettings();
  });
}

type SettingsModalModule = typeof import("../components/settings-modal");

let settingsModal: Promise<SettingsModalModule> | undefined;
let openingSettings = false;

// The settings modal is large and only needed once the user opens it, so it is
// loaded on demand instead of with the dashboard.
function loadSettingsModal(): Promise<SettingsModalModule> {
  settingsModal ??= import("../components/settings-modal").catch(
    (error: unknown) => {
      // Let the next attempt try again instead of caching the failure.
      settingsModal = undefined;
      throw error;
    },
  );
  return settingsModal;
}

async function openSettings(): Promise<void> {
  // Ignore repeat clicks while the chunk is still loading.
  if (openingSettings) return;
  openingSettings = true;

  try {
    const { showSettingsModal } = await loadSettingsModal();
    const original = state.get("settings");

    settingsPreview.start();
    showSettingsModal({
      settings: original,
      recentlyOpenedEnabled: state.get("recentlyOpened").enabled,
      onPreview: (settings) => state.set("settings", {
        ...settings,
        googleAutocomplete: original.googleAutocomplete,
      }),
      onSave: async (settings, recentlyOpenedEnabled) => {
        if (recentlyOpenedEnabled !== undefined) await setRecentlyOpenedEnabled(recentlyOpenedEnabled);
        settingsPreview.end();
        state.set("settings", settings);
      },
      onCancel: () => {
        settingsPreview.end();
        state.set("settings", original);
      },
      onExport: exportSettings,
      onClearRecentlyOpened: async () => {
        await clearRecentlyOpened();
        showToast("Recently opened cleared");
      },
      onImport: async (file) => {
        // Drop any unsaved preview; the import then sets what it contains.
        settingsPreview.end();
        state.set("settings", original);
        await importSettings(file);
      },
    });
  } catch (error) {
    console.error("Failed to open settings.", error);
    showToast("Couldn't open settings");
  } finally {
    openingSettings = false;
  }
}

function bindNavigationEvents(appRoot: HTMLElement): void {
  delegate(appRoot, "[data-favorite-group-switch]", "change", (_event, target) => {
    if (target instanceof HTMLSelectElement) state.set("activeFavoriteGroupId", target.value);
  });
  delegate(appRoot, "[data-view]", "click", (_event, target) => {
    const view = getDatasetValue(target, "view");
    if (!isDashboardView(view)) return;

    state.set("activeFolderId", "");
    state.set("settings", { ...state.get("settings"), dashboardView: view });
  });

  delegate(appRoot, "button[data-folder-id]", "click", (_event, target) => {
    const folderId = getDatasetValue(target, "folderId");
    const previous = state.get("activeFolderId");
    if (folderId === previous) return;

    state.set("activeFolderId", folderId);
    renderSections(appRoot);
    const returnTile = previous
      ? appRoot.querySelector<HTMLElement>(`.folder-card[data-folder-id="${CSS.escape(previous)}"]`)
      : null;
    const focusTarget = returnTile
      ?? appRoot.querySelector<HTMLElement>("[data-current-folder]")
      ?? appRoot.querySelector<HTMLElement>('[data-view="folders"]');
    focusTarget?.focus({ preventScroll: true });
  });
}

function bindBookmarkEvents(appRoot: HTMLElement, dragState: DragState): void {
  delegate(appRoot, ".bookmark-card", "click", (event, target) => {
    if (dragState.suppressNextCardClick) {
      event.preventDefault();
      event.stopPropagation();
      dragState.suppressNextCardClick = false;
      return;
    }

    if (!(event instanceof MouseEvent) || event.defaultPrevented || !(target instanceof HTMLAnchorElement)) return;
    if (!state.get("recentlyOpened").enabled) return;
    const bookmark = findDashboardItem(getBookmarkId(target));
    const recorded = bookmark && recordRecentlyOpened(bookmark);
    if (recorded && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      // Let recording finish before a same-tab open unloads this dashboard.
      const href = target.href;
      event.preventDefault();
      void recorded.then(() => { window.location.href = href; });
    }
  });

  delegate(appRoot, ".bookmark-card", "auxclick", (event, target) => {
    if (!(event instanceof MouseEvent) || event.button !== 1 || event.defaultPrevented) return;
    if (!state.get("recentlyOpened").enabled) return;
    const bookmark = findDashboardItem(getBookmarkId(target));
    if (bookmark) void recordRecentlyOpened(bookmark);
  });

  delegate(appRoot, ".bookmark-card", "contextmenu", (event, target) => {
    event.preventDefault();
    const bookmark = findDashboardItem(getBookmarkId(target));
    if (!bookmark || !(event instanceof MouseEvent)) return;

    // The keyboard menu key reports a point that may be nowhere near the
    // tile, so open beside the tile unless the pointer is on it.
    const rect = target.getBoundingClientRect();
    const onTile =
      event.clientX >= rect.left && event.clientX <= rect.right &&
      event.clientY >= rect.top && event.clientY <= rect.bottom;
    showContextMenu(
      bookmark,
      onTile ? { x: event.clientX, y: event.clientY } : { x: rect.left, y: rect.bottom + 4 },
      handleContextAction,
    );
  });

  delegate(appRoot, '[data-action="tile-menu"]', "click", (event, target) => {
    event.preventDefault();
    const bookmark = findDashboardItem(getBookmarkId(target));
    if (!bookmark) return;

    const rect = target.getBoundingClientRect();
    showContextMenu(bookmark, { x: rect.left, y: rect.bottom + 4 }, handleContextAction);
  });

  delegate(appRoot, ".bookmark-card", "pointerdown", (event, target) => {
    if (!(event instanceof PointerEvent) || event.button !== 0) return;

    dragState.pointerDragId = getBookmarkId(target);
    dragState.pointerOverId = dragState.pointerDragId;
    dragState.pointerStartX = event.clientX;
    dragState.pointerStartY = event.clientY;
    dragState.pointerMoved = false;
  });

  delegate(appRoot, ".bookmark-card", "pointermove", (event, target) => {
    if (!(event instanceof PointerEvent) || !dragState.pointerDragId) return;

    const dx = Math.abs(event.clientX - dragState.pointerStartX);
    const dy = Math.abs(event.clientY - dragState.pointerStartY);
    dragState.pointerMoved = dragState.pointerMoved || dx > 8 || dy > 8;
    dragState.pointerOverId = getBookmarkId(target);
    if (dragState.pointerMoved) {
      markDropTarget(appRoot, dragState.pointerOverId, dragState.pointerDragId);
    }
  });

  delegate(appRoot, ".bookmark-card", "pointerup", (event, target) => {
    if (!dragState.pointerDragId) return;

    const dropTarget =
      event instanceof PointerEvent
        ? document
            .elementFromPoint(event.clientX, event.clientY)
            ?.closest<HTMLElement>(".bookmark-card")
        : target.closest<HTMLElement>(".bookmark-card");
    const targetId = dropTarget?.dataset.bookmarkId || dragState.pointerOverId;
    if (
      dragState.pointerMoved &&
      targetId &&
      dragState.pointerDragId !== targetId
    ) {
      event.preventDefault();
      dragState.dropHandled = true;
      dragState.suppressNextCardClick = true;
      reorderBookmarks(dragState.pointerDragId, targetId);
    }

    dragState.pointerDragId = "";
    dragState.pointerOverId = "";
    dragState.pointerMoved = false;
    markDropTarget(appRoot, "");
  });

  delegate(appRoot, ".bookmark-card", "dragstart", (event, target) => {
    dragState.draggedId = getBookmarkId(target);
    dragState.dragOverId = "";
    dragState.dropHandled = false;

    if (event instanceof DragEvent && event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", dragState.draggedId);
    }

    target.classList.add("opacity-50", "scale-105");
  });

  delegate(appRoot, ".bookmark-card", "dragend", (event, target) => {
    const dropTarget =
      event instanceof DragEvent
        ? document
            .elementFromPoint(event.clientX, event.clientY)
            ?.closest<HTMLElement>(".bookmark-card")
        : null;
    const targetId = dropTarget?.dataset.bookmarkId || dragState.dragOverId;

    if (
      !dragState.dropHandled &&
      dragState.draggedId &&
      targetId &&
      dragState.draggedId !== targetId
    ) {
      reorderBookmarks(dragState.draggedId, targetId);
    }

    target.classList.remove("opacity-50", "scale-105");
    markDropTarget(appRoot, "");
    dragState.draggedId = "";
    dragState.dragOverId = "";
    dragState.dropHandled = false;
  });

  delegate(appRoot, ".bookmark-card", "dragenter", (_event, target) => {
    dragState.dragOverId = getBookmarkId(target);
  });

  delegate(appRoot, ".bookmark-card", "dragover", (event) => {
    event.preventDefault();
    const target =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>(".bookmark-card")
        : null;
    dragState.dragOverId = target?.dataset.bookmarkId ?? dragState.dragOverId;
    markDropTarget(appRoot, dragState.dragOverId, dragState.draggedId);

    if (event instanceof DragEvent && event.dataTransfer) {
      event.dataTransfer.dropEffect = "move";
    }
  });

  delegate(appRoot, ".bookmark-card", "drop", (event, target) => {
    event.preventDefault();
    markDropTarget(appRoot, "");
    const targetId = getBookmarkId(target);
    const sourceId =
      event instanceof DragEvent
        ? event.dataTransfer?.getData("text/plain") || dragState.draggedId
        : dragState.draggedId;

    if (sourceId && sourceId !== targetId) {
      dragState.dropHandled = true;
      reorderBookmarks(sourceId, targetId);
    }
  });
}

function bindKeyboardShortcuts(appRoot: HTMLElement): void {
  document.addEventListener("keydown", (event) => {
    if (event.key === "," && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      appRoot
        .querySelector<HTMLElement>('[data-action="open-settings"]')
        ?.click();
    }
  });
}

/**
 * Outlines the tile a dragged tile would land on. Pass an empty id to clear
 * it; the dragged tile itself is never marked.
 */
function markDropTarget(appRoot: HTMLElement, targetId: string, sourceId = ""): void {
  const current = appRoot.querySelector<HTMLElement>(".bookmark-card.drop-target");
  if (current?.dataset.bookmarkId === targetId) return;

  current?.classList.remove("drop-target");
  if (!targetId || targetId === sourceId) return;

  appRoot
    .querySelector<HTMLElement>(`.bookmark-card[data-bookmark-id="${CSS.escape(targetId)}"]`)
    ?.classList.add("drop-target");
}

function createDragState(): DragState {
  return {
    suppressNextCardClick: false,
    draggedId: "",
    dragOverId: "",
    dropHandled: false,
    pointerDragId: "",
    pointerOverId: "",
    pointerStartX: 0,
    pointerStartY: 0,
    pointerMoved: false,
  };
}

function getBookmarkId(target: Element): string {
  return getDatasetValue(target, "bookmarkId");
}

function getDatasetValue(target: Element, key: string): string {
  return target instanceof HTMLElement ? (target.dataset[key] ?? "") : "";
}

function isDashboardView(value: unknown): value is DashboardView {
  return (
    typeof value === "string" &&
    (DASHBOARD_VIEWS as readonly string[]).includes(value)
  );
}
