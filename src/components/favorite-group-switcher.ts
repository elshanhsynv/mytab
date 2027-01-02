import type { FavoriteGroup } from "../types";
import { ALL_FAVORITES_LABEL } from "../utils/favorite-groups";

const control = "h-9 rounded-full border border-white/20 bg-slate-950/55 px-3 text-sm font-medium text-white transition hover:bg-slate-950/75 focus-visible:outline-2 focus-visible:outline-violet-300";

export function createFavoriteGroupSwitcher(groups: readonly FavoriteGroup[], activeId: string): HTMLElement {
  const toolbar = document.createElement("div");
  toolbar.className = "mb-3 flex flex-wrap items-center justify-center gap-2";
  if (groups.length) {
    const select = document.createElement("select");
    select.className = `${control} max-w-full sm:max-w-64`;
    select.dataset.favoriteGroupSwitch = "";
    select.setAttribute("aria-label", "Favorites group");
    select.append(new Option(ALL_FAVORITES_LABEL, ""));
    for (const group of groups) select.append(new Option(group.name, group.id));
    select.value = activeId;
    toolbar.append(select);
  }
  if (activeId) toolbar.append(groupAction("Edit group", "edit-favorite-group"));
  toolbar.append(groupAction("New group", "new-favorite-group"));
  return toolbar;
}

function groupAction(label: string, action: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.action = action;
  button.setAttribute("aria-haspopup", "dialog");
  button.className = control;
  button.textContent = label;
  return button;
}
