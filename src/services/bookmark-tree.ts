import type { BookmarkItem, Folder } from '../types';

export function readBookmarkTree(tree: ChromeBookmarkNode[]): { bookmarks: BookmarkItem[]; folders: Folder[] } {
  const folders: Folder[] = [];
  const bookmarks: BookmarkItem[] = [];

  for (const root of tree) {
    walk(root.children ?? [], folders, bookmarks);
  }

  // Keep each folder's links together in the flat Bookmarks view.
  for (const folder of folders) {
    for (const item of folder.items) bookmarks.push(item);
  }

  return { bookmarks, folders };
}

function walk(nodes: ChromeBookmarkNode[], folders: Folder[], looseBookmarks: BookmarkItem[], parent?: Folder): void {
  for (const [index, node] of nodes.entries()) {
    const order = node.index ?? index;
    if (node.url) {
      (parent?.items ?? looseBookmarks).push({
        id: node.id,
        title: node.title || node.url,
        url: node.url,
        source: 'bookmark',
        folderId: parent?.id,
        folderPath: parent?.path,
        dateAdded: node.dateAdded,
        order,
      });
      continue;
    }

    const title = node.title || 'Untitled folder';
    const folder: Folder = {
      id: node.id,
      title,
      parentId: parent?.id,
      path: parent ? `${parent.path} / ${title}` : title,
      items: [],
      order,
    };
    folders.push(folder);
    walk(node.children ?? [], folders, looseBookmarks, folder);
  }
}
