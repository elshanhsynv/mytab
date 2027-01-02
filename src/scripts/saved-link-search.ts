import type { BookmarkItem, FavoriteGroup } from "../types";
import type { SearchResult } from "./search-results";

const MAX_SAVED_RESULTS = 5;

export function findSavedLinks(
    query: string,
    favorites: readonly BookmarkItem[],
    bookmarks: readonly BookmarkItem[],
    directUrl: string | null,
    groups: readonly FavoriteGroup[] = [],
): SearchResult[] {
    const normalized = normalize(query);
    if (!normalized) return [];

    const terms = normalized.split(" ");
    const groupNames = new Map(groups.map(({ id, name }) => [id, name]));
    const matches: { rank: number; url: string; host: string; item: BookmarkItem; location?: string }[] = [];

    for (const items of [favorites, bookmarks]) {
        for (const item of items) {
            const title = normalize(item.title);
            const location = item.favoriteGroupId ? groupNames.get(item.favoriteGroupId) : item.folderPath;
            const haystack = `${title} ${normalize(item.url)} ${normalize(location ?? "")}`;
            if (!terms.every((term) => haystack.includes(term))) continue;

            const url = webUrl(item.url);
            if (!url || url.href === directUrl) continue;

            const host = url.hostname.replace(/^www\./, "");
            const rank = title === normalized || host === normalized ? 0 : title.startsWith(normalized) ? 1 : 2;
            const duplicate = matches.findIndex((match) => match.url === url.href);
            if (duplicate !== -1) {
                if (matches[duplicate].rank <= rank) continue;
                matches.splice(duplicate, 1);
            }

            // Keep a small ranked result set even when thousands of bookmarks match.
            const index = matches.findIndex((match) => match.rank > rank);
            if (index >= 0) {
                matches.splice(index, 0, { rank, url: url.href, host, item, location });
            } else if (matches.length < MAX_SAVED_RESULTS) {
                matches.push({ rank, url: url.href, host, item, location });
            }
            if (matches.length > MAX_SAVED_RESULTS) matches.pop();
        }
    }

    return matches.map(({ url, host, item, location }) => ({
        key: `saved:${url}`,
        name: item.title.trim() || host,
        value: url,
        directLink: true,
        bookmark: item,
        detail: [item.source === "favorite" ? "Favorite" : "Bookmark", location, host]
            .filter(Boolean)
            .join(" · "),
    }));
}

function normalize(value: string): string {
    return value.toLowerCase().trim().replace(/\s+/g, " ");
}

function webUrl(value: string): URL | undefined {
    try {
        const url = new URL(value);
        if (url.protocol === "https:" || url.protocol === "http:") return url;
    } catch {
        // Malformed saved URLs cannot be opened by the search bar.
    }
}
