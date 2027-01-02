import { bookmarkService } from "../services/bookmarks";
import type { BookmarkItem } from "../types";
import { normalizeFavoriteUrl } from "../utils/dashboard-data";
import { getPageWindow } from "../utils/pagination";

interface BookmarkPickerOptions {
  load: () => Promise<{ bookmarks: readonly BookmarkItem[]; favorites: readonly BookmarkItem[] }>;
  groupName?: string;
  onAdd: (bookmarks: BookmarkItem[]) => Promise<void>;
}

const PAGE_SIZE = 20;
const CHOOSE_BUTTON = '[data-action="choose-bookmarks"]';

export function showBookmarkPicker({ load, groupName, onAdd }: BookmarkPickerOptions): void {
  if (document.querySelector("dialog[data-bookmark-picker][open]")) return;

  const dialog = document.createElement("dialog");
  dialog.dataset.bookmarkPicker = "";
  dialog.setAttribute("aria-labelledby", "bookmark-picker-title");
  dialog.className = "fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-2xl border border-white/15 bg-zinc-950 text-white shadow-2xl backdrop:bg-black/60";
  dialog.innerHTML = `
    <form class="flex max-h-[85dvh] flex-col gap-3 p-4 sm:p-5">
      <h2 id="bookmark-picker-title" class="text-lg font-semibold">Choose from bookmarks</h2>
      <p data-picker-destination class="text-sm text-white/70" hidden></p>
      <label class="grid gap-1.5 text-sm font-medium">
        Find bookmarks
        <input type="search" autofocus class="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 focus-visible:outline-2 focus-visible:outline-violet-300" />
      </label>
      <p data-results-status role="status" class="text-sm text-white/70">Loading bookmarks…</p>
      <p data-picker-error role="alert" class="text-sm text-red-300" hidden></p>
      <ul class="min-h-0 overflow-y-auto rounded-xl" aria-label="Matching bookmarks"></ul>
      <div data-page-controls hidden class="flex items-center justify-between gap-2 text-sm">
        <button type="button" data-previous class="rounded-lg px-2 py-1 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-40">Previous</button>
        <span data-page-label class="text-white/70"></span>
        <button type="button" data-next class="rounded-lg px-2 py-1 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-40">Next</button>
      </div>
      <footer class="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-3">
        <span data-selected-count role="status" class="mr-auto text-sm text-white/70"></span>
        <button type="button" data-cancel class="rounded-lg px-3 py-2 text-sm hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300">Cancel</button>
        <button type="submit" disabled class="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-zinc-900 focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-40">Add selected</button>
      </footer>
    </form>`;

  const form = dialog.querySelector<HTMLFormElement>("form")!;
  const destination = form.querySelector<HTMLElement>("[data-picker-destination]")!;
  const error = form.querySelector<HTMLElement>("[data-picker-error]")!;
  const cancel = form.querySelector<HTMLButtonElement>("[data-cancel]")!;
  if (groupName) {
    destination.textContent = `Add to ${groupName}`;
    destination.hidden = false;
  }
  const query = form.querySelector<HTMLInputElement>("input")!;
  const list = form.querySelector<HTMLUListElement>("ul")!;
  const status = form.querySelector<HTMLElement>("[data-results-status]")!;
  const count = form.querySelector<HTMLElement>("[data-selected-count]")!;
  const add = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const pageControls = form.querySelector<HTMLElement>("[data-page-controls]")!;
  const pageLabel = form.querySelector<HTMLElement>("[data-page-label]")!;
  const previous = form.querySelector<HTMLButtonElement>("[data-previous]")!;
  const next = form.querySelector<HTMLButtonElement>("[data-next]")!;

  const selected = new Map<string, BookmarkItem>();
  let available: BookmarkItem[] = [];
  let matches: BookmarkItem[] = [];
  let currentPage = 0;
  let saving = false;

  const renderPage = (requestedPage: number): void => {
    const page = getPageWindow(matches.length, PAGE_SIZE, requestedPage);
    currentPage = page.currentPage;
    list.replaceChildren(...matches.slice(page.start, page.end).map((bookmark) => createBookmarkRow(
      bookmark,
      selected.has(bookmark.url),
      (checked) => {
        if (checked) selected.set(bookmark.url, bookmark);
        else selected.delete(bookmark.url);
        count.textContent = selected.size ? `${selected.size} selected` : "";
        add.disabled = saving || selected.size === 0;
      },
    )));
    list.scrollTop = 0;
    status.textContent = matches.length === 1 ? "1 bookmark" : `${matches.length} bookmarks`;
    if (!matches.length) status.textContent = "No bookmarks match your search.";
    pageControls.hidden = page.pageCount < 2;
    pageLabel.textContent = `Page ${currentPage + 1} of ${page.pageCount}`;
    previous.disabled = currentPage === 0;
    next.disabled = currentPage >= page.pageCount - 1;
  };

  const filter = (): void => {
    if (!available.length) return;
    const seen = new Set<string>();
    matches = bookmarkService.search(available, query.value).filter(({ url }) => {
      if (seen.has(url)) return false;
      seen.add(url);
      return true;
    });
    renderPage(0);
  };

  query.addEventListener("input", filter);
  query.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) event.preventDefault();
  });
  dialog.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape" && !event.isComposing) {
      event.preventDefault();
      if (!saving) dialog.close();
    }
  });
  previous.addEventListener("click", () => {
    renderPage(currentPage - 1);
    if (previous.disabled) next.focus();
  });
  next.addEventListener("click", () => {
    renderPage(currentPage + 1);
    if (next.disabled) previous.focus();
  });
  cancel.addEventListener("click", () => dialog.close());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving || selected.size === 0) return;
    saving = true;
    add.disabled = true;
    cancel.disabled = true;
    error.hidden = true;
    try {
      await onAdd([...selected.values()]);
      dialog.close();
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message : "Couldn't add the selected bookmarks.";
      error.hidden = false;
    } finally {
      saving = false;
      add.disabled = selected.size === 0;
      cancel.disabled = false;
    }
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    // Adding favorites can replace the opener with the populated view's button.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        document.querySelector<HTMLButtonElement>(CHOOSE_BUTTON)?.focus();
      }
    });
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();

  void load().then(({ bookmarks, favorites }) => {
    if (!dialog.open) return;
    const savedUrls = new Set(favorites.map((favorite) => normalizeFavoriteUrl(favorite.url)));
    available = bookmarks.flatMap((bookmark) => {
      const url = normalizeFavoriteUrl(bookmark.url);
      return url && !savedUrls.has(url) ? [{ ...bookmark, url }] : [];
    });
    if (available.length) filter();
    else status.textContent = bookmarks.length ? "No new web bookmarks to add." : "You don’t have any bookmarks yet.";
  }).catch(() => {
    if (dialog.open) status.textContent = "Couldn’t load bookmarks. Close and reopen the picker to try again.";
  });
}

function createBookmarkRow(bookmark: BookmarkItem, checked: boolean, onChange: (checked: boolean) => void): HTMLLIElement {
  const row = document.createElement("li");
  const label = document.createElement("label");
  label.className = "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 hover:bg-white/5 focus-within:bg-white/10";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "size-4 shrink-0 accent-violet-400 focus-visible:outline-2 focus-visible:outline-violet-300";
  checkbox.checked = checked;
  checkbox.addEventListener("change", () => onChange(checkbox.checked));

  const content = document.createElement("span");
  content.className = "min-w-0";
  const title = document.createElement("span");
  title.className = "block truncate text-sm font-medium";
  title.textContent = bookmark.title.trim() || bookmark.url;
  const detail = document.createElement("span");
  detail.className = "block truncate text-xs text-white/60";
  detail.textContent = [bookmark.folderPath, bookmark.url].filter(Boolean).join(" · ");
  content.append(title, detail);
  label.append(checkbox, content);
  row.append(label);
  return row;
}
