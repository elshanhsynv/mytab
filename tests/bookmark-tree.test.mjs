import assert from 'node:assert/strict';
import test from 'node:test';
import { readBookmarkTree } from '../src/services/bookmark-tree.ts';
import { getFolderIndex, getFolderTrail } from '../src/utils/bookmark-folders.ts';

test('rebuilds parent IDs and paths from a snapshot without parentId fields', () => {
  const { folders, bookmarks } = readBookmarkTree([{ id: '0', title: '', children: [
    { id: '1', title: 'Bookmarks bar', children: [
      { id: 'before', title: 'Before', url: 'https://before.example/' },
      { id: 'docs-work', title: 'Docs', children: [
        { id: 'nested', title: 'Reference', children: [
          { id: 'work-link', title: 'Links', url: 'https://work.example/' },
        ] },
      ] },
      { id: 'after', title: 'After', url: 'https://after.example/' },
    ] },
    { id: '2', title: 'Other bookmarks', children: [
      { id: 'docs-personal', title: 'Docs', children: [
        { id: 'personal-link', title: 'Links', url: 'https://personal.example/' },
      ] },
    ] },
    { id: '3', title: 'Mobile bookmarks', children: [] },
  ] }]);

  const { byId, children } = getFolderIndex(folders);
  assert.deepEqual(children.get(undefined).map(({ id }) => id), ['1', '2', '3']);
  assert.deepEqual(children.get('1').map(({ id, parentId, order }) => [id, parentId, order]), [
    ['docs-work', '1', 1],
  ]);
  assert.deepEqual(getFolderTrail(byId, 'nested').map(({ title }) => title), ['Bookmarks bar', 'Docs', 'Reference']);
  assert.deepEqual(getFolderTrail(byId, 'missing'), []);

  // The parent retains Chrome's mixed sibling positions, and the flat
  // Bookmarks listing still keeps a folder's bookmarks together.
  assert.deepEqual(byId.get('1').items.map(({ id, order }) => [id, order]), [
    ['before', 0], ['after', 2],
  ]);
  assert.deepEqual(bookmarks.map(({ id, folderPath }) => [id, folderPath]), [
    ['before', 'Bookmarks bar'],
    ['after', 'Bookmarks bar'],
    ['work-link', 'Bookmarks bar / Docs / Reference'],
    ['personal-link', 'Other bookmarks / Docs'],
  ]);
});
