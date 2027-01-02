import { debounce, type DebouncedFunction } from "../utils/debounce";
import {
    APP_CONFIG,
    type SearchEngineId,
} from "../config";
import { getSearchEngine } from "./search-engines";
import { SearchResultRenderer, type SearchResult, type SuggestionStatus } from "./search-results";
import { recognizeUrl } from "./url-utils";
import { fetchSearchSuggestions } from "./suggestions";

const DEBOUNCE_MS = APP_CONFIG.SEARCH.DEBOUNCE_MS;

export interface SearchControllerOptions {
    input: HTMLInputElement;
    renderer: SearchResultRenderer;
    getEngineId: () => SearchEngineId;
    googleAutocompleteEnabled: () => boolean;
    findSavedLinks: (query: string, directUrl: string | null) => SearchResult[];
    getRecentlyOpened: () => SearchResult[];
    onSelect: (result: SearchResult, openInNewTab: boolean) => void;
}

export class SearchController {
    private readonly input: HTMLInputElement;
    private readonly renderer: SearchResultRenderer;
    private readonly getEngineId: () => SearchEngineId;
    private readonly googleAutocompleteEnabled: SearchControllerOptions["googleAutocompleteEnabled"];
    private readonly findSavedLinks: SearchControllerOptions["findSavedLinks"];
    private readonly getRecentlyOpened: SearchControllerOptions["getRecentlyOpened"];
    private readonly onSelect: SearchControllerOptions["onSelect"];
    private readonly debouncedRefresh: DebouncedFunction<() => void>;
    private abortController: AbortController | null = null;
    private savedResults: SearchResult[] = [];
    private webSuggestions: string[] = [];
    private status: SuggestionStatus = "ready";

    constructor(options: SearchControllerOptions) {
        this.input = options.input;
        this.renderer = options.renderer;
        this.getEngineId = options.getEngineId;
        this.googleAutocompleteEnabled = options.googleAutocompleteEnabled;
        this.findSavedLinks = options.findSavedLinks;
        this.getRecentlyOpened = options.getRecentlyOpened;
        this.onSelect = options.onSelect;
        this.debouncedRefresh = debounce(() => void this.refresh(), DEBOUNCE_MS);
        this.bindEvents();
    }

    cancel(): void {
        this.abortController?.abort();
        this.abortController = null;
        this.debouncedRefresh.cancel();
    }

    refreshSettings(): void {
        if (document.activeElement === this.input) this.startSearch();
    }

    refreshSavedLinks(): void {
        const query = this.input.value.trim();
        if (!query || document.activeElement !== this.input) return;
        this.savedResults = this.findSavedLinks(query, recognizeUrl(query));
        this.renderResults(query);
    }

    refreshRecentlyOpened(resetSelection = false): void {
        if (this.input.value.trim() || document.activeElement !== this.input) return;
        const results = this.getRecentlyOpened();
        if (results.length) this.renderer.setResults(results, "ready", resetSelection, "Recently opened");
        else this.renderer.clear();
    }

    destroy(): void {
        this.cancel();

        this.input.removeEventListener("input", this.handleInputEvent);
        this.input.removeEventListener("keydown", this.handleKeyDownEvent);
        this.input.removeEventListener("focus", this.handleFocus);
        this.input.removeEventListener("blur", this.handleBlur);
    }

    private bindEvents(): void {
        this.input.addEventListener("input", this.handleInputEvent);
        this.input.addEventListener("keydown", this.handleKeyDownEvent);
        this.input.addEventListener("focus", this.handleFocus);
        this.input.addEventListener("blur", this.handleBlur);
    }

    private readonly handleInputEvent = (): void => {
        this.startSearch(true);
    };

    private startSearch(resetSelection = false): void {
        this.cancel();
        const query = this.input.value.trim();

        if (!query) {
            this.refreshRecentlyOpened(resetSelection);
            return;
        }

        const directUrl = recognizeUrl(query);
        const fetchSuggestions = !directUrl && this.googleAutocompleteEnabled();
        this.savedResults = this.findSavedLinks(query, directUrl);
        this.webSuggestions = [];
        this.status = fetchSuggestions ? "loading" : "ready";
        this.renderResults(query, resetSelection);
        if (fetchSuggestions) this.debouncedRefresh();
    }

    private readonly handleKeyDownEvent = (event: KeyboardEvent): void => {
        if (event.isComposing) return;

        switch (event.key) {
            case "ArrowDown":
            case "ArrowUp":
                event.preventDefault();
                if (!this.renderer.isOpen) this.refreshRecentlyOpened(true);
                this.renderer.moveSelection(event.key === "ArrowDown" ? 1 : -1);
                break;
            case "Enter": {
                event.preventDefault();
                const selected = this.renderer.getSelectedResult();
                const query = this.input.value.trim();
                const result = selected ?? (query ? this.createResult(query, true) : undefined);
                if (result) this.onSelect(result, event.ctrlKey || event.metaKey);
                break;
            }
        }
    };

    private readonly handleFocus = (): void => {
        this.startSearch(true);
    };

    private readonly handleBlur = (): void => {
        this.cancel();
        this.renderer.hide();
    };

    private async refresh(): Promise<void> {
        const query = this.input.value.trim();
        if (!query || !this.googleAutocompleteEnabled() || document.activeElement !== this.input) return;

        const abortController = new AbortController();
        this.abortController = abortController;

        try {
            const suggestions = await fetchSearchSuggestions(query, abortController.signal);

            if (!this.isCurrentRequest(query, abortController.signal)) return;

            this.webSuggestions = uniqueStrings([query, ...suggestions]).slice(1);
            this.status = this.webSuggestions.length ? "ready" : "empty";
        } catch (error) {
            if (!this.isCurrentRequest(query, abortController.signal)) return;

            console.warn("[Search] Suggestions unavailable:", error);
            this.status = "unavailable";
        }
        this.renderResults(query);
    }

    private isCurrentRequest(query: string, signal: AbortSignal): boolean {
        return document.activeElement === this.input && !signal.aborted && this.input.value.trim() === query;
    }

    private renderResults(query: string, resetSelection = false): void {
        this.renderer.setResults([
            this.createResult(query, true),
            ...this.savedResults,
            ...this.webSuggestions.map((value) => this.createResult(value, false)),
        ], this.status, resetSelection);
    }

    private createResult(value: string, isQuery: boolean): SearchResult {
        const directUrl = recognizeUrl(value);

        return {
            key: isQuery ? "query" : `suggestion:${value}`,
            name: value,
            value: directUrl ?? value,
            directLink: Boolean(directUrl),
            detail: directUrl
                ? "Open address"
                : isQuery
                    ? `Search with ${getSearchEngine(this.getEngineId()).name}`
                    : undefined,
        };
    }
}

function uniqueStrings(values: string[]): string[] {
    const seen = new Set<string>();

    return values.filter((value) => {
        const normalized = value.trim();
        const key = normalized.toLocaleLowerCase();

        if (!normalized || seen.has(key)) {
            return false;
        }

        seen.add(key);
        return true;
    });
}
