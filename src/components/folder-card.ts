import type { Folder } from '../types';
import type { CardDensity } from '../dashboard/types';
import { icons } from './icons';

const styles = {
  card:
    'folder-card group relative flex w-full flex-col items-center justify-center rounded-2xl bg-white/10 text-center text-white backdrop-blur-xl ring-1 ring-white/10 transition duration-200 hover:-translate-y-1 hover:border-white/25 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300',
  icon: 'shrink-0 text-violet-300 transition group-hover:scale-105 [&_svg]:size-full',
  name: 'max-w-full truncate text-sm font-medium text-white/80',
  newFolder:
    'group relative flex aspect-square w-full flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-white/20 bg-white/5 p-4 text-center text-white backdrop-blur-xl transition duration-200 hover:-translate-y-1 hover:border-white/35 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300',
  newFolderIcon: 'size-11 text-white/60 transition group-hover:scale-105 group-hover:text-white/85 [&_svg]:size-full',
  count:
    'absolute right-1.5 top-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-400/15 px-1 text-xs font-semibold text-violet-200',
};

export function createFolderCard(folder: Folder, childFolderCount: number, density?: CardDensity): HTMLElement {
  const card = document.createElement('button');
  const layout = density === 'compact' ? 'gap-2 py-2' : density === 'comfortable' ? 'gap-3 py-3' : 'aspect-square gap-4 p-4';
  const iconSize = density === 'compact' ? 'size-10' : density === 'comfortable' ? 'size-12' : 'size-11';
  card.className = `${styles.card} ${layout}`;
  card.type = 'button';
  card.dataset.folderId = folder.id;
  card.title = folder.path;
  const count = folder.items.length + childFolderCount;

  card.setAttribute(
    'aria-label',
    `${folder.title}, ${count} item${count === 1 ? '' : 's'}`
  );

  card.innerHTML = `
    <span class="${styles.icon} ${iconSize}" aria-hidden="true">${icons.folder}</span>
    <span class="${styles.name}">${escapeText(folder.title)}</span>
    <span class="${styles.count}">${count}</span>
  `;
  return card;
}

function escapeText(value: string): string {
  const span = document.createElement('span');
  span.textContent = value;
  return span.innerHTML;
}

/** A dashed "+" card after the folders, for creating a bookmark folder. */
export function createNewFolderCard(): HTMLElement {
  const card = document.createElement('button');
  card.className = styles.newFolder;
  card.type = 'button';
  card.dataset.action = 'new-folder';

  const icon = document.createElement('span');
  icon.className = styles.newFolderIcon;
  icon.innerHTML = icons.plus;

  const name = document.createElement('span');
  name.className = styles.name;
  name.textContent = 'New folder';

  card.append(icon, name);
  return card;
}
