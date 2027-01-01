import type { CardDensity } from "../dashboard/types";
import type { Folder } from "../types";
import { GRID_BREAKPOINTS, withPinnedFlags } from "../dashboard/items";
import { createAddFavoriteCard } from "./add-favorite-card";
import { asListItem, createBookmarkGrid, MAX_STAGGER_INDEX } from "./bookmark-grid";
import { createFolderCard, createNewFolderCard } from "./folder-card";
import { createPagination } from "./pagination";
import { createSection } from "./section";
import { ArrowLeft, createElement } from "lucide";
import { getPageWindow } from "../utils/pagination";

type FolderViewOptions = {
    folders: Folder[];
    pinnedIds: string[];
    activeFolderId: string;
    density: CardDensity;
    columns: number;
    rows: number;
    itemsPerPage: number;
    currentPage: number;
    /** Hides the "add" tiles while the dashboard is filtered. */
    isSearching: boolean;
    onPageChange: (page: number) => void;
    signal: AbortSignal;
};

const styles = {
    folderGrid:
        "mx-auto grid w-full justify-center gap-3 [grid-template-columns:repeat(2,minmax(0,128px))] sm:gap-5 sm:[grid-template-columns:repeat(4,minmax(0,142px))]",
    folderHeader: "mb-4 flex px-10 items-center justify-between",
    backButton:
        "inline-flex items-center rounded-full gap-1.5 border border-white/15 bg-white/10 px-4 py-2 text-sm font-semibold text-white/75 shadow-lg backdrop-blur-xl transition hover:bg-white/15 hover:text-white",
    folderTitle: "truncate text-sm font-semibold text-white/70",
    launcherGrid:
        "mx-auto grid w-full justify-center gap-3 [grid-template-columns:repeat(3,minmax(0,92px))] sm:gap-4 sm:[grid-template-columns:repeat(5,minmax(0,104px))] lg:[grid-template-columns:repeat(var(--grid-columns),minmax(0,112px))] xl:[grid-template-columns:repeat(var(--grid-columns),minmax(0,118px))]",
    launcherGridCompact:
        "mx-auto grid w-full justify-center gap-2 [grid-template-columns:repeat(3,minmax(0,78px))] sm:gap-3 sm:[grid-template-columns:repeat(5,minmax(0,88px))] lg:[grid-template-columns:repeat(var(--grid-columns),minmax(0,96px))] xl:[grid-template-columns:repeat(var(--grid-columns),minmax(0,104px))]",
};

export function renderFoldersView(
    {
        folders,
        pinnedIds,
        activeFolderId,
        density,
        columns,
        rows,
        itemsPerPage,
        currentPage,
        isSearching,
        onPageChange,
        signal,
    }: FolderViewOptions,
): DocumentFragment {
    const fragment = document.createDocumentFragment();
    const activeFolder = folders.find((folder) => folder.id === activeFolderId);

    if (activeFolder) {
        const items = activeFolder.items;
        // The "Add bookmark" tile takes the slot after the last bookmark.
        const page = getPageWindow(
            items.length + (isSearching ? 0 : 1),
            itemsPerPage,
            currentPage,
        );
        fragment.append(createFolderHeader(activeFolder.title));
        const grid = createBookmarkGrid(
            withPinnedFlags(items.slice(page.start, page.end), pinnedIds),
            gridClass(density),
            density,
            columns,
        );
        if (!isSearching && page.end > items.length) {
            grid.append(asListItem(
                createAddFavoriteCard(
                    density,
                    Math.min(items.length - page.start, MAX_STAGGER_INDEX),
                    {
                        action: "add-bookmark",
                        label: "Add bookmark",
                        ariaLabel: `Add bookmark to ${activeFolder.title}`,
                    },
                ),
            ));
        }
        const pagination = createPagination({
            currentPage: page.currentPage,
            pageCount: page.pageCount,
            onPageChange,
            signal,
        });
        const content = pagination ? document.createElement("div") : grid;

        if (pagination) content.append(grid, pagination);
        fragment.append(
            createSection(
                "",
                content,
                "No websites match your search.",
            ),
        );
        return fragment;
    }

    // Folder cards have their own two/four-column layout. Keep New folder
    // reachable on every unfiltered page, even for very large libraries.
    const folderColumns = window.matchMedia(GRID_BREAKPOINTS[0]).matches ? 4 : 2;
    const page = getPageWindow(
        folders.length,
        rows * folderColumns - (isSearching ? 0 : 1),
        currentPage,
    );
    const folderGrid = document.createElement("div");
    folderGrid.className = styles.folderGrid;
    for (const folder of folders.slice(page.start, page.end)) {
        folderGrid.append(createFolderCard(folder));
    }
    if (!isSearching) folderGrid.append(createNewFolderCard());
    const pagination = createPagination({
        currentPage: page.currentPage,
        pageCount: page.pageCount,
        onPageChange,
        signal,
    });
    const content = pagination ? document.createElement("div") : folderGrid;
    if (pagination) content.append(folderGrid, pagination);
    fragment.append(
        createSection("", content, "No folders match your search."),
    );
    return fragment;
}


function createFolderHeader(titleText: string): HTMLElement {
    const header = document.createElement("div");
    header.className = styles.folderHeader;

    const backButton = document.createElement("button");
    backButton.className = styles.backButton;
    backButton.type = "button";
    backButton.dataset.action = "close-folder";

    const icon = createElement(ArrowLeft, {
        width: 16,
        height: 16,
        "aria-hidden": "true",
    });

    backButton.append(icon, document.createTextNode("Back to folders"));

    const title = document.createElement("span");
    title.className = styles.folderTitle;
    title.textContent = titleText;

    header.append(backButton, title);
    return header;
}

export function gridClass(density: CardDensity): string {
    return density === "compact"
        ? styles.launcherGridCompact
        : styles.launcherGrid;
}
