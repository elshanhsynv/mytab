import { icons } from "./icons";

const styles = {
  panel:
    "empty-surface mx-auto grid max-w-md justify-items-center gap-3 rounded-2xl bg-slate-950/40 px-5 py-6 text-center text-white backdrop-blur-md",
  icon:
    "grid size-12 place-items-center rounded-2xl bg-white/10 text-white [&_svg]:size-6",
  title: "text-base font-semibold text-white",
  text: "max-w-sm text-sm leading-6 text-white/90",
  actions: "mt-1 flex flex-wrap justify-center gap-3",
  primary:
    "inline-flex h-9 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-zinc-900 transition hover:bg-white/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 [&_svg]:size-4",
  secondary:
    "inline-flex h-9 items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 text-sm font-semibold text-white transition hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300",
};

/**
 * Shown instead of an empty Favorites grid, so a new user sees what the view
 * is for and can reach the bookmarks they already have.
 */
export function createFavoritesWelcome(groupName?: string): HTMLElement {
  const panel = document.createElement("div");
  panel.className = styles.panel;

  const icon = document.createElement("span");
  icon.className = styles.icon;
  icon.innerHTML = icons.star;

  const title = document.createElement("h2");
  title.className = styles.title;
  title.textContent = groupName ? `No favorites in ${groupName}` : "Add your first favorite";

  const text = document.createElement("p");
  text.className = styles.text;
  text.textContent = groupName
    ? "Add a link here or edit an existing favorite to move it into this group."
    : "Add the sites you use most as favorites.";

  const actions = document.createElement("div");
  actions.className = styles.actions;

  const add = document.createElement("button");
  add.type = "button";
  add.className = styles.primary;
  add.dataset.action = "add-favorite";
  add.innerHTML = `${icons.plus}<span>Add favorite</span>`;
  actions.append(add, createChooseBookmarksButton());

  panel.append(icon, title, text, actions);
  return panel;
}

export function createChooseBookmarksButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = styles.secondary;
  button.dataset.action = "choose-bookmarks";
  button.setAttribute("aria-haspopup", "dialog");
  button.textContent = "Choose from bookmarks";
  return button;
}
