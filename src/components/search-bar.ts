import type { SearchEngineId } from "../config";
import { state } from "../core/state";
import { SearchController } from "../scripts/search-controller";
import { findSavedLinks } from "../scripts/saved-link-search";
import {
    SEARCH_ENGINES,
    SEARCH_ENGINE_OPTIONS,
} from "../scripts/search-engines";
import { searchOrNavigate } from "../scripts/search-or-navigate";
import { SearchResultRenderer, type SearchResult } from "../scripts/search-results";
import { recordRecentlyOpened } from "../services/recently-opened";
import {
    createDropdown,
    type Dropdown,
} from "./dropdown";
import { showToast } from "../dashboard/toast";
import { icons } from "./icons";
import { debounce } from "../utils/debounce";

const SEARCH_PLACEHOLDER = "Search saved links or the web";
const DASHBOARD_FILTER_DELAY_MS = 80;

const styles = {
    wrapper:
        "group relative z-10 flex h-14 w-full max-w-2xl items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.055] px-4 shadow-[0_8px_40px_-16px_rgba(0,0,0,0.5)] backdrop-blur-xl transition-[background-color,border-color,box-shadow,color] duration-200 hover:border-white/[0.13] hover:bg-white/[0.07] focus-within:z-20 focus-within:border-violet-300/75 focus-within:bg-white/[0.075] focus-within:shadow-[0_0_0_4px_rgba(167,139,250,0.06),0_12px_48px_-16px_rgba(0,0,0,0.6)] sm:mt-8 sm:h-16 sm:px-5",
    srOnly: "sr-only",
    icon:
        "flex size-5 shrink-0 items-center justify-center text-white/60 transition-colors duration-200 group-focus-within:text-white/70",
    input:
        "min-w-0 flex-1 bg-transparent text-[15px] font-normal text-white outline-none placeholder:text-white/55 selection:bg-violet-400/20 sm:text-base [&::-webkit-search-cancel-button]:appearance-none",
    shortcut:
        "hidden h-7 min-w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 text-[11px] font-medium text-white/50 sm:flex transition-[background-color,border-color,box-shadow,color] duration-150 group-focus-within:border-white/[0.05] group-focus-within:bg-transparent group-focus-within:text-white/20",
    clear:
        "hidden rounded-lg p-1.5 text-white/55 transition-colors hover:bg-white/[0.06] hover:text-white/75 [&_svg]:size-4",
    engine: "shrink-0",
    suggestions:
        "absolute left-0 right-0 top-[calc(100%+10px)] z-50 hidden max-h-[50dvh] overflow-y-auto overscroll-contain rounded-2xl border border-white/[0.1] bg-[#111522]/95 p-1.5 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.85)] backdrop-blur-2xl",
};

let searchBarId = 0;

export function createSearchBar(signal: AbortSignal): HTMLElement {
    const inputId = `search-input-${++searchBarId}`;
    const wrapper = document.createElement("div");

    wrapper.className = styles.wrapper;
    wrapper.setAttribute("role", "search");
    wrapper.innerHTML = `
        <label class="${styles.srOnly}" for="${inputId}">
            ${SEARCH_PLACEHOLDER}
        </label>
        <span class="${styles.icon}" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="m21 21-4.35-4.35m1.35-5.4a6.75 6.75 0 1 1-13.5 0 6.75 6.75 0 0 1 13.5 0Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            </svg>
        </span>
        <input id="${inputId}" class="${styles.input}" type="search" placeholder="${SEARCH_PLACEHOLDER}" autocomplete="off" autocapitalize="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${inputId}-suggestions" />
        <button class="${styles.clear}" type="button" aria-label="Clear search">
            ${icons.x}
        </button>
        <div class="${styles.engine}" data-search-engine></div>
        <span class="${styles.shortcut}" aria-hidden="true">/</span>
        <div id="${inputId}-suggestions" role="listbox" class="${styles.suggestions}" aria-label="Search suggestions"></div>
    `;

    const input = wrapper.querySelector<HTMLInputElement>("input");
    const clear = wrapper.querySelector<HTMLButtonElement>("button[aria-label='Clear search']");
    const engine = wrapper.querySelector<HTMLElement>("[data-search-engine]");
    const suggestions = wrapper.querySelector<HTMLElement>(`#${CSS.escape(`${inputId}-suggestions`)}`);

    if (!input || !clear || !engine || !suggestions) {
        return wrapper;
    }

    const searchInput = input;
    const clearButton = clear;
    const searchEngineContainer = engine;
    const suggestionContainer = suggestions;

    let currentEngineId = state.get("settings").defaultSearchEngine;
    let engineDropdown: Dropdown<SearchEngineId> | null = null;

    const openResult = (result: SearchResult, openInNewTab: boolean): void => {
        const recorded = result.bookmark && recordRecentlyOpened(result.bookmark);
        if (recorded && !openInNewTab) {
            const engineId = currentEngineId;
            void recorded.then(() => searchOrNavigate(result.value, engineId));
        } else {
            searchOrNavigate(result.value, currentEngineId, openInNewTab);
        }
    };

    const renderer = new SearchResultRenderer({
        container: suggestionContainer,
        input: searchInput,
        onSelect: openResult,
    });

    const controller = new SearchController({
        input: searchInput,
        renderer,
        getEngineId: () => currentEngineId,
        googleAutocompleteEnabled: () => state.get("settings").googleAutocomplete,
        findSavedLinks: (query, directUrl) => {
            const { items, groups } = state.get("favoriteLibrary");
            return findSavedLinks(query, items, state.get("bookmarks"), directUrl, groups);
        },
        getRecentlyOpened: () => state.get("recentlyOpened").items.map((bookmark) => ({
            key: `recent:${bookmark.url}`,
            name: bookmark.title,
            value: bookmark.url,
            detail: bookmark.folderPath ?? new URL(bookmark.url).hostname,
            directLink: true,
            bookmark,
        })),
        onSelect: openResult,
    });

    const updateClearButton = (): void => {
        clearButton.classList.toggle("hidden", searchInput.value.length === 0);
    };

    // What's typed here also filters the tiles on the dashboard. Filtering
    // waits for a short pause in typing so fast typists don't rebuild the grid
    // on every key.
    const syncDashboardQuery = debounce((): void => {
        if (state.get("searchQuery") !== searchInput.value) {
            state.set("searchQuery", searchInput.value);
        }
    }, DASHBOARD_FILTER_DELAY_MS);

    const onInput = (): void => {
        updateClearButton();
        syncDashboardQuery();
        // Clearing the box restores the tiles right away.
        if (!searchInput.value) syncDashboardQuery.flush();
    };

    const selectEngine = (engineId: SearchEngineId): void => {
        state.set("settings", {
            ...state.get("settings"),
            defaultSearchEngine: engineId,
        });
        searchInput.focus();
        showToast(`${SEARCH_ENGINES[engineId].name} is now your default search engine`);
    };

    engineDropdown = createDropdown({
        ariaLabel: "Search engine",
        options: SEARCH_ENGINE_OPTIONS,
        value: currentEngineId,
        variant: "search",
        onChange: selectEngine,
        iconHtml: (engineId) => {
            const engine = SEARCH_ENGINES[engineId];

            return engine.icon
                ? `<img src="${engine.icon}" alt="" aria-hidden="true" />`
                : "";
        },
    });
    searchEngineContainer.append(engineDropdown.element);

    const unsubscribeSettings = state.subscribe("settings", (settings, previous) => {
        const engineChanged = settings.defaultSearchEngine !== currentEngineId;
        if (engineChanged) {
            currentEngineId = settings.defaultSearchEngine;
            engineDropdown?.setValue(currentEngineId);
        }

        if (engineChanged || settings.googleAutocomplete !== previous.googleAutocomplete) {
            controller.refreshSettings();
        }
    });
    const unsubscribeFavorites = state.subscribe("favoriteLibrary", () => controller.refreshSavedLinks());
    const unsubscribeBookmarks = state.subscribe("bookmarks", () => controller.refreshSavedLinks());
    const unsubscribeRecent = state.subscribe("recentlyOpened", () => controller.refreshRecentlyOpened());

    const onInputKeyDown = (event: KeyboardEvent): void => {
        if (event.isComposing || event.key !== "Escape") return;
        if (searchInput.value) {
            event.preventDefault();
            onClear();
        } else if (renderer.isOpen) {
            event.preventDefault();
            renderer.hide();
        }
    };

    function onClear(): void {
        controller.cancel();
        searchInput.value = "";
        renderer.clear();
        updateClearButton();
        syncDashboardQuery();
        syncDashboardQuery.flush();
        searchInput.focus();
        controller.refreshRecentlyOpened(true);
    }

    const onDocumentKeyDown = (event: KeyboardEvent): void => {
        const target = event.target;

        if (
            target instanceof HTMLElement &&
            target.closest("input, textarea, select, [contenteditable]")
        ) {
            return;
        }

        if (
            event.key !== "/" &&
            !((event.ctrlKey || event.metaKey) && event.code === "KeyK")
        ) {
            return;
        }

        event.preventDefault();
        searchInput.focus();
        searchInput.select();
    };

    searchInput.addEventListener("input", onInput);
    searchInput.addEventListener("keydown", onInputKeyDown);
    clearButton.addEventListener("click", onClear);
    document.addEventListener("keydown", onDocumentKeyDown);

    // Torn down together with the dashboard shell that owns this search bar.
    signal.addEventListener(
        "abort",
        () => {
            searchInput.removeEventListener("input", onInput);
            searchInput.removeEventListener("keydown", onInputKeyDown);
            clearButton.removeEventListener("click", onClear);
            document.removeEventListener("keydown", onDocumentKeyDown);
            unsubscribeSettings();
            unsubscribeFavorites();
            unsubscribeBookmarks();
            unsubscribeRecent();
            syncDashboardQuery.cancel();
            // Any replacement search bar starts empty, so drop the old filter too.
            state.set("searchQuery", "");
            engineDropdown?.destroy();
            controller.destroy();
            renderer.destroy();
        },
        { once: true },
    );
    updateClearButton();

    return wrapper;
}
