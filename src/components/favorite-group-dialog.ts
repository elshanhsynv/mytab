import type { FavoriteGroup } from "../types";
import { MAX_GROUP_NAME_LENGTH } from "../utils/favorite-groups";

type FavoriteGroupDialogOptions = {
  group?: FavoriteGroup;
  onSave: (name: string) => Promise<void>;
  onDelete: () => Promise<void>;
};

export function showFavoriteGroupDialog({ group, onSave, onDelete }: FavoriteGroupDialogOptions): void {
  if (document.querySelector("dialog[data-favorite-group-dialog][open]")) return;

  const dialog = document.createElement("dialog");
  dialog.dataset.favoriteGroupDialog = "";
  dialog.setAttribute("aria-labelledby", "favorite-group-title");
  dialog.className = "fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-zinc-950 text-white shadow-2xl backdrop:bg-black/60";
  dialog.innerHTML = `
    <form class="grid gap-4 p-5">
      <h2 id="favorite-group-title" class="text-lg font-semibold">${group ? "Edit Favorites group" : "New Favorites group"}</h2>
      <label class="grid gap-1.5 text-sm font-medium">
        Group name
        <input name="groupName" autofocus required maxlength="${MAX_GROUP_NAME_LENGTH}" aria-describedby="favorite-group-error" class="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 focus-visible:outline-2 focus-visible:outline-violet-300" />
      </label>
      <p id="favorite-group-error" role="alert" class="text-sm text-red-300" hidden></p>
      ${group ? '<p class="text-sm text-white/70">Deleting this group ungroups its favorites.</p>' : ""}
      <footer class="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-3">
        ${group ? '<button type="button" data-delete-favorite-group class="mr-auto rounded-lg px-3 py-2 text-sm text-red-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-40">Delete group</button>' : ""}
        <button type="button" data-cancel class="rounded-lg px-3 py-2 text-sm hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-40">Cancel</button>
        <button type="submit" class="rounded-lg bg-white px-3 py-2 text-sm font-semibold text-zinc-900 focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-40">${group ? "Save group" : "Create group"}</button>
      </footer>
    </form>`;

  const form = dialog.querySelector<HTMLFormElement>("form")!;
  const name = form.querySelector<HTMLInputElement>("input")!;
  const error = form.querySelector<HTMLElement>("[role=alert]")!;
  name.value = group?.name ?? "";
  let saving = false;
  const run = async (action: () => Promise<void>): Promise<void> => {
    if (saving) return;
    saving = true;
    const controls = form.querySelectorAll<HTMLInputElement | HTMLButtonElement>("input, button");
    controls.forEach((control) => { control.disabled = true; });
    error.hidden = true;
    try {
      await action();
      dialog.close();
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message : "Couldn't save this group.";
      error.hidden = false;
    } finally {
      controls.forEach((control) => { control.disabled = false; });
      saving = false;
      if (dialog.open) name.focus();
    }
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = name.value;
    void run(() => onSave(value));
  });
  form.querySelector("[data-delete-favorite-group]")?.addEventListener("click", () => void run(onDelete));
  form.querySelector("[data-cancel]")?.addEventListener("click", () => dialog.close());
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  dialog.addEventListener("cancel", (event) => { if (saving) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    dialog.remove();
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      const fallback = document.querySelector<HTMLElement>("[data-favorite-group-switch]")
        ?? document.querySelector<HTMLElement>('[data-action="new-favorite-group"]');
      fallback?.focus();
    });
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
}
