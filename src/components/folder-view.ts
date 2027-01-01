import type { CardDensity } from "../dashboard/types";
import type { BookmarkItem, Folder } from "../types";
import { GRID_BREAKPOINTS, withPinnedFlags } from "../dashboard/items";
import { createAddFavoriteCard } from "./add-favorite-card";
import { asListItem, createBookmarkGrid, createBookmarkTile } from "./bookmark-grid";
import { createFolderCard, createNewFolderCard } from "./folder-card";
import { createPagination } from "./pagination";
import { createSection } from "./section";
import { getPageWindow } from "../utils/pagination";

type FolderViewOptions = {
    trail: Folder[];
    entries: (Folder | BookmarkItem)[];
    children: ReadonlyMap<string | undefined, Folder[]>;
    pinnedIds: string[];
    density: CardDensity;
    columns: number;
    rows: number;
    itemsPerPage: number;
    currentPage: number;
    isSearching: boolean;
    onPageChange: (page: number) => void;
    signal: AbortSignal;
};

const styles = {
    folderGrid:
        "mx-auto grid w-full justify-center gap-3 [grid-template-columns:repeat(2,minmax(0,128px))] sm:gap-5 sm:[grid-template-columns:repeat(4,minmax(0,142px))]",
    breadcrumb:
        "block max-w-48 truncate rounded-md px-2 py-1 text-sm font-medium sm:max-w-60",
    launcherGrid:
        "mx-auto grid w-full justify-center gap-3 [grid-template-columns:repeat(3,minmax(0,92px))] sm:gap-4 sm:[grid-template-columns:repeat(5,minmax(0,104px))] lg:[grid-template-columns:repeat(var(--grid-columns),minmax(0,112px))] xl:[grid-template-columns:repeat(var(--grid-columns),minmax(0,118px))]",
    launcherGridCompact:
        "mx-auto grid w-full justify-center gap-2 [grid-template-columns:repeat(3,minmax(0,78px))] sm:gap-3 sm:[grid-template-columns:repeat(5,minmax(0,88px))] lg:[grid-template-columns:repeat(var(--grid-columns),minmax(0,96px))] xl:[grid-template-columns:repeat(var(--grid-columns),minmax(0,104px))]",
};

export function renderFoldersView({
    trail, entries, children, pinnedIds, density, columns, rows, itemsPerPage,
    currentPage, isSearching, onPageChange, signal,
}: FolderViewOptions): DocumentFragment {
    const fragment = document.createDocumentFragment();
    const active = trail.at(-1);
    const rootColumns = window.matchMedia(GRID_BREAKPOINTS[0]).matches ? 4 : 2;
    const reserveNewFolder = !active && !isSearching;
    const addTiles = active && !isSearching ? 2 : 0;
    const page = getPageWindow(
        entries.length + addTiles,
        active ? itemsPerPage : rows * rootColumns - Number(reserveNewFolder),
        currentPage,
    );

    if (active) fragment.append(createBreadcrumbs(trail));
    const grid = createBookmarkGrid([], active ? gridClass(density) : styles.folderGrid, density, columns);
    const visible = entries.slice(page.start, page.end);
    const links = withPinnedFlags(visible.filter((item): item is BookmarkItem => "url" in item), pinnedIds);
    let linkIndex = 0;
    for (const [index, item] of visible.entries()) {
        const tile = "items" in item
            ? asListItem(createFolderCard(item, children.get(item.id)?.length ?? 0, active ? density : undefined))
            : createBookmarkTile(links[linkIndex++], index, density);
        grid.append(tile);
    }

    if (active && addTiles) {
        const actions = [
            { action: "add-bookmark", label: "Add bookmark", ariaLabel: `Add bookmark to ${active.title}` },
            { action: "new-folder", label: "New folder", ariaLabel: `New folder in ${active.title}` },
        ];
        const firstAction = Math.max(0, page.start - entries.length);
        const endAction = page.end - entries.length;
        for (const action of actions.slice(firstAction, Math.max(0, endAction))) {
            grid.append(asListItem(createAddFavoriteCard(density, grid.childElementCount, action)));
        }
    }
    if (reserveNewFolder) grid.append(asListItem(createNewFolderCard()));

    const pagination = createPagination({
        currentPage: page.currentPage,
        pageCount: page.pageCount,
        onPageChange,
        signal,
    });
    const content = pagination ? document.createElement("div") : grid;
    if (pagination) content.append(grid, pagination);
    fragment.append(createSection("", content, "No bookmarks or folders match your search."));
    return fragment;
}

function createBreadcrumbs(trail: Folder[]): HTMLElement {
    const nav = document.createElement("nav");
    nav.setAttribute("aria-label", "Bookmark folder path");
    nav.className = "mx-auto mb-3 w-fit max-w-full";

    const list = document.createElement("ol");
    list.className = "flex flex-wrap items-center gap-y-1";
    const crumbs = [{ id: "", title: "Folders" }, ...trail];
    for (const [index, crumb] of crumbs.entries()) {
        const item = document.createElement("li");
        item.className = "flex min-w-0 items-center";
        if (index > 0) {
            const separator = document.createElement("span");
            separator.textContent = "/";
            separator.className = "text-white/40";
            separator.setAttribute("aria-hidden", "true");
            item.append(separator);
        }

        if (index === crumbs.length - 1) {
            const current = document.createElement("span");
            current.textContent = crumb.title;
            current.title = crumb.title;
            current.className = `${styles.breadcrumb} text-white focus-visible:outline-2 focus-visible:outline-violet-300`;
            current.setAttribute("aria-current", "page");
            current.dataset.currentFolder = "";
            current.tabIndex = -1;
            item.append(current);
        } else {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = crumb.title;
            button.title = crumb.title;
            button.className = `${styles.breadcrumb} text-white/75 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-violet-300`;
            button.dataset.folderId = crumb.id;
            if (index === crumbs.length - 2) button.dataset.action = "close-folder";
            item.append(button);
        }
        list.append(item);
    }
    nav.append(list);
    return nav;
}

export function gridClass(density: CardDensity): string {
    return density === "compact" ? styles.launcherGridCompact : styles.launcherGrid;
}
