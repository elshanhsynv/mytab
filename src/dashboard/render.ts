import { createAddFavoriteCard } from "../components/add-favorite-card";
import {
    asListItem,
    createBookmarkGrid,
    MAX_STAGGER_INDEX,
} from "../components/bookmark-grid";
import { createClock } from "../components/clock";
import { gridClass, renderFoldersView } from "../components/folder-view";
import { createChooseBookmarksButton, createFavoritesWelcome } from "../components/favorites-welcome";
import { createFavoriteGroupSwitcher } from "../components/favorite-group-switcher";
import { createGreeting } from "../components/greeting";
import { createPagination } from "../components/pagination";
import { createSearchBar } from "../components/search-bar";
import { createSection } from "../components/section";

import { createSettingsButton } from "../components/settings-button";
import { createViewSwitch } from "../components/view-switch";
import { state } from "../core/state";
import { bookmarkService } from "../services/bookmarks";
import { getWallpaperBackground } from "../services/wallpapers";
import type { AppState, DashboardSettings } from "../types";
import { getFavoriteGroup } from "../utils/favorite-groups";
import { getPageWindow, type PageWindow } from "../utils/pagination";
import {
    getFolderContents,
    getGridPageSize,
    getSortedBookmarks,
    sortLauncherItems,
    withPinnedFlags,
} from "./items";
import { dashboardStyles as styles } from "./styles";
import type { VisibleDashboardData } from "./types";

type PaginatedView = "favorites" | "bookmarks";

const dashboardPages: Record<PaginatedView, number> = {
    favorites: 0,
    bookmarks: 0,
};

let paginationQuery = "";
const folderPages = new Map<string, number>();
let lastFavoriteGroupId = "";
let sectionsController: AbortController | undefined;
let shellController: AbortController | undefined;
let pendingSectionsFrame = 0;
// Which screen the last sections render showed. The card entrance animation
// only plays when this changes (or the page changes), not when a search or
// pin just reshuffles the tiles on the same screen.
let lastSectionsScreen = "";
let animateNextSections = false;
let loadingBookmarks = true;

// The empty Favorites welcome panel includes the Chrome bookmark count.
export function needsBookmarks(current: Readonly<AppState>): boolean {
    return current.settings.dashboardView !== "favorites";
}

export function finishLoadingBookmarks(appRoot: HTMLElement): void {
    loadingBookmarks = false;
    const current = state.getState();
    if (!needsBookmarks(current)) return;

    // The initial grid can arrive during the search bar's debounce window.
    // Use the live query now so we don't render an obsolete page first.
    const input = appRoot.querySelector<HTMLInputElement>('[role="search"] input[type="search"]');
    if (input && input.value !== current.searchQuery) {
        state.set("searchQuery", input.value);
    }
    renderSections(appRoot);
}

export function renderDashboard(appRoot: HTMLElement): void {
    const settings = state.get("settings");
    document.body.className =
        "min-h-screen overflow-x-hidden bg-slate-950 bg-cover bg-center bg-fixed font-sans antialiased";

    // Stops the old clock timer and search bar listeners before replacing them.
    shellController?.abort();
    const controller = new AbortController();
    shellController = controller;

    appRoot.replaceChildren(createDashboardShell(settings, controller.signal));
    renderSections(appRoot);
}

/** Renders the sections on the next frame, coalescing repeated requests. */
export function scheduleSectionsRender(appRoot: HTMLElement): void {
    if (pendingSectionsFrame) return;

    pendingSectionsFrame = window.requestAnimationFrame(() => {
        pendingSectionsFrame = 0;
        renderSections(appRoot);
    });
}

export function renderSections(appRoot: HTMLElement): void {
    // A render now already reflects the latest state, so drop any queued one.
    if (pendingSectionsFrame) {
        window.cancelAnimationFrame(pendingSectionsFrame);
        pendingSectionsFrame = 0;
    }

    sectionsController?.abort();
    sectionsController = undefined;

    const content = appRoot.querySelector<HTMLElement>(
        "[data-dashboard-content]",
    );
    if (!content) return;

    const current = state.getState();
    if (loadingBookmarks && needsBookmarks(current)) {
        content.setAttribute("aria-busy", "true");
        content.replaceChildren(createViewSwitch(current.settings.dashboardView));
        return;
    }
    content.removeAttribute("aria-busy");

    const controller = new AbortController();
    sectionsController = controller;
    resetPaginationForQuery(current.searchQuery);
    if (current.activeFavoriteGroupId !== lastFavoriteGroupId) {
        lastFavoriteGroupId = current.activeFavoriteGroupId;
        dashboardPages.favorites = 0;
    }
    const visibleData = getVisibleDashboardData(current);
    const screen = `${visibleData.settings.dashboardView}:${current.activeFolderId}`;
    // Search results should be visible immediately, including when the user
    // started typing before the first page arrived.
    const firstSearch = !lastSectionsScreen && current.searchQuery.trim() !== "";
    const animate = animateNextSections || (screen !== lastSectionsScreen && !firstSearch);
    lastSectionsScreen = screen;
    animateNextSections = false;
    const fragment = document.createDocumentFragment();
    fragment.append(createViewSwitch(visibleData.settings.dashboardView));

    if (visibleData.settings.dashboardView === "folders") {
        fragment.append(
            renderFoldersView(
                {
                    ...getFolderContents(current),
                    pinnedIds: current.pinnedIds,
                    density: visibleData.settings.cardDensity,
                    columns: visibleData.settings.gridColumns,
                    rows: visibleData.settings.gridRows,
                    itemsPerPage: visibleData.itemsPerPage,
                    currentPage: folderPages.get(current.activeFolderId) ?? 0,
                    isSearching: current.searchQuery.trim().length > 0,
                    onPageChange: (selectedPage) => {
                        folderPages.set(current.activeFolderId, selectedPage);
                        animateNextSections = true;
                        renderSections(appRoot);
                    },
                    signal: controller.signal,
                },
            ),
        );
    }

    if (visibleData.settings.dashboardView === "favorites") {
        fragment.append(
            renderFavoritesView(appRoot, visibleData, current, controller.signal),
        );
    }

    if (visibleData.settings.dashboardView === "bookmarks") {
        fragment.append(
            renderBookmarksView(
                appRoot,
                visibleData,
                current,
                controller.signal,
            ),
        );
    }

    content.classList.toggle("dashboard-content--settled", !animate);
    const focused = document.activeElement;
    const restoreViewFocus = content.contains(focused) && focused?.closest("[data-view]");
    const restoreGroupFocus = content.contains(focused) && focused?.matches("[data-favorite-group-switch]");
    content.replaceChildren(fragment);
    if (restoreViewFocus) {
        content.querySelector<HTMLButtonElement>('[data-view][aria-pressed="true"]')?.focus({ preventScroll: true });
    } else if (restoreGroupFocus) {
        (content.querySelector<HTMLElement>("[data-favorite-group-switch]")
            ?? content.querySelector<HTMLElement>('[data-action="new-favorite-group"]'))?.focus({ preventScroll: true });
    }
}

export function applyAppearance(settings: DashboardSettings): void {
    document.body.style.backgroundImage = getWallpaperBackground(
        settings.wallpaperId,
        settings.wallpaperUrl,
    );
}

function createDashboardShell(
    settings: DashboardSettings,
    signal: AbortSignal,
): HTMLElement {
    const dashboard = document.createElement("main");
    dashboard.className = styles.dashboard;

    const header = document.createElement("header");

    header.className = [
        styles.header,
        settings.showGreeting
            ? styles.headerWithGreeting
            : styles.headerWithoutGreeting,
    ].join(" ");

    if (settings.showGreeting) {
        header.append(createGreeting(settings));
    }

    header.append(createSettingsButton());

    const hero = document.createElement("div");
    hero.className = styles.hero;
    hero.dataset.dashboardHero = "true";

    hero.append(createClock(settings, signal));

    if (settings.showSearch) {
        hero.append(createSearchBar(signal));
    }

    const content = document.createElement("div");
    content.className = styles.content;
    content.dataset.dashboardContent = "true";

    dashboard.append(header, hero, content);

    return dashboard;
}

function getVisibleDashboardData(
    current: Readonly<AppState>,
): VisibleDashboardData {
    const settings = current.settings;
    const view = settings.dashboardView;
    const favorites = view === "favorites"
        ? bookmarkService.search(current.favoriteLibrary.items, current.searchQuery)
        : [];
    const bookmarks = view === "bookmarks"
        ? bookmarkService.search(getSortedBookmarks(current), current.searchQuery)
        : [];

    return {
        settings,
        itemsPerPage: getGridPageSize(
            settings.gridRows,
            settings.gridColumns,
        ),
        favorites,
        bookmarks,
    };
}

function renderFavoritesView(
    appRoot: HTMLElement,
    data: VisibleDashboardData,
    current: Readonly<AppState>,
    signal: AbortSignal,
): HTMLElement {
    const { groups } = current.favoriteLibrary;
    const group = getFavoriteGroup(groups, current.activeFavoriteGroupId);
    const favorites = group ? data.favorites.filter((favorite) => favorite.favoriteGroupId === group.id) : data.favorites;
    const sites = sortLauncherItems(favorites, current.pinnedIds);
    const isSearching = current.searchQuery.trim().length > 0;
    const switcher = createFavoriteGroupSwitcher(groups, group?.id ?? "");

    if (sites.length === 0 && !isSearching) {
        const section = createSection("", createFavoritesWelcome(group?.name));
        section.prepend(switcher);
        return section;
    }
    const page = getDashboardPageWindow(
        "favorites",
        sites.length + (isSearching ? 0 : 1),
        data.itemsPerPage,
    );
    const grid = createBookmarkGrid(
        withPinnedFlags(sites.slice(page.start, page.end), current.pinnedIds),
        gridClass(data.settings.cardDensity),
        data.settings.cardDensity,
        data.settings.gridColumns,
    );

    if (!isSearching && page.start <= sites.length && page.end > sites.length) {
        grid.append(
            asListItem(
                createAddFavoriteCard(
                    data.settings.cardDensity,
                    Math.min(sites.length - page.start, MAX_STAGGER_INDEX),
                ),
            ),
        );
    }

    const section = createPaginatedSection(
        grid,
        page,
        "No favorites match your search.",
        (selectedPage) => {
            dashboardPages.favorites = selectedPage;
            animateNextSections = true;
            renderSections(appRoot);
        },
        signal,
    );
    section.prepend(switcher);
    if (!isSearching) {
        const actions = document.createElement("div");
        actions.className = "mt-4 flex justify-center";
        actions.append(createChooseBookmarksButton());
        section.append(actions);
    }
    return section;
}

function renderBookmarksView(
    appRoot: HTMLElement,
    data: VisibleDashboardData,
    current: Readonly<AppState>,
    signal: AbortSignal,
): HTMLElement {
    const sites = data.bookmarks;
    const page = getDashboardPageWindow(
        "bookmarks",
        sites.length,
        data.itemsPerPage,
    );
    const grid = createBookmarkGrid(
        withPinnedFlags(sites.slice(page.start, page.end), current.pinnedIds),
        gridClass(data.settings.cardDensity),
        data.settings.cardDensity,
        data.settings.gridColumns,
    );
    return createPaginatedSection(
        grid,
        page,
        current.searchQuery.trim() ? "No bookmarks match your search." : "Bookmarks you save in your browser will appear here.",
        (selectedPage) => {
            dashboardPages.bookmarks = selectedPage;
            animateNextSections = true;
            renderSections(appRoot);
        },
        signal,
    );
}

function resetPaginationForQuery(query: string): void {
    if (query === paginationQuery) return;

    paginationQuery = query;
    dashboardPages.favorites = 0;
    dashboardPages.bookmarks = 0;
    folderPages.clear();
}

function getDashboardPageWindow(
    view: PaginatedView,
    itemCount: number,
    itemsPerPage: number,
): PageWindow {
    const page = getPageWindow(itemCount, itemsPerPage, dashboardPages[view]);
    dashboardPages[view] = page.currentPage;
    return page;
}

function createPaginatedSection(
    grid: HTMLElement,
    page: PageWindow,
    emptyText: string,
    onPageChange: (page: number) => void,
    signal: AbortSignal,
): HTMLElement {
    const pagination = createPagination({
        currentPage: page.currentPage,
        pageCount: page.pageCount,
        onPageChange,
        signal,
    });
    if (!pagination) return createSection("", grid, emptyText);

    const content = document.createElement("div");
    content.append(grid, pagination);
    return createSection("", content, emptyText);
}
