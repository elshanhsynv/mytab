import type { Folder } from '../types';

type FolderIndex = {
  byId: Map<string, Folder>;
  children: Map<string | undefined, Folder[]>;
};

const indexes = new WeakMap<Folder[], FolderIndex>();

export function getFolderIndex(folders: Folder[]): FolderIndex {
  const cached = indexes.get(folders);
  if (cached) return cached;

  const byId = new Map<string, Folder>();
  const children = new Map<string | undefined, Folder[]>();
  for (const folder of folders) {
    byId.set(folder.id, folder);
    const siblings = children.get(folder.parentId);
    if (siblings) siblings.push(folder);
    else children.set(folder.parentId, [folder]);
  }

  const index = { byId, children };
  indexes.set(folders, index);
  return index;
}

export function getFolderTrail(byId: ReadonlyMap<string, Folder>, folderId: string): Folder[] {
  const trail: Folder[] = [];
  let folder = byId.get(folderId);
  while (folder) {
    trail.push(folder);
    folder = folder.parentId === undefined ? undefined : byId.get(folder.parentId);
  }
  return trail.reverse();
}
