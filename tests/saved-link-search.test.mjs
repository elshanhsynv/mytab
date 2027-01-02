import assert from 'node:assert/strict';
import test from 'node:test';
import { findSavedLinks } from '../src/scripts/saved-link-search.ts';

function bookmark(title, url, folderPath) {
  return { id: url, source: 'bookmark', title, url, folderPath };
}

test('finds a favorite by its group name and labels the result', () => {
  const favorite = { ...bookmark('Inbox', 'https://mail.example/'), source: 'favorite', favoriteGroupId: 'work' };
  const groups = [{ id: 'work', name: 'Work projects' }];
  assert.equal(findSavedLinks('projects inbox', [favorite], [], null, groups)[0].detail,
    'Favorite · Work projects · mail.example');
});

test('ranks title and domain matches across both sources', () => {
  const favorite = { ...bookmark('Project docs', 'https://work.example/docs'), source: 'favorite' };
  const bookmarks = [
    bookmark('Home', 'https://home.example/', 'Work / Docs'),
    bookmark('Docs mirror', 'https://docs.example/'),
    bookmark('Docs', 'https://official.example/'),
  ];

  const matches = findSavedLinks(' DOCS ', [favorite], bookmarks, null);
  assert.deepEqual(matches.map(({ name }) => name), ['Docs', 'Docs mirror', 'Project docs', 'Home']);
  assert.match(matches[2].detail, /Favorite/);
  assert.equal(matches[3].detail, 'Bookmark · Work / Docs · home.example');
  assert.deepEqual(findSavedLinks('docs.example', [], bookmarks, null).map(({ name }) => name), ['Docs mirror']);
  assert.deepEqual(findSavedLinks('docs home', [], bookmarks, null).map(({ name }) => name), ['Home']);
  assert.deepEqual(findSavedLinks('work docs', [], bookmarks, null).map(({ name }) => name), ['Home']);
});

test('collapses equivalent URLs and prefers the stronger title match', () => {
  const favorite = { ...bookmark('Web docs', 'https://example.com'), source: 'favorite' };
  const exact = bookmark('Docs', 'https://example.com/');
  const other = bookmark('Docs reference', 'https://example.com/reference');

  const matches = findSavedLinks('docs', [favorite], [exact, other], null);
  assert.deepEqual(matches.map(({ name }) => name), ['Docs', 'Docs reference']);
  assert.equal(matches[0].key, findSavedLinks('docs', [favorite], [], null)[0].key);
  assert.deepEqual(
    findSavedLinks('example.com', [favorite], [exact, other], 'https://example.com/').map(({ value }) => value),
    [other.url],
  );
});

test('bounds results and skips unsupported URLs', () => {
  const bookmarks = [
    bookmark('Docs', 'javascript:void(0)'),
    bookmark('Docs', 'invalid url'),
    ...Array.from({ length: 10 }, (_, index) => bookmark(`Docs ${index}`, `https://example.com/${index}`)),
    bookmark('Docs', 'https://official.example/'),
  ];
  const matches = findSavedLinks('docs', [], bookmarks, null);
  assert.equal(matches.length, 5);
  assert.equal(matches[0].value, 'https://official.example/');
  assert.equal(matches[4].value, 'https://example.com/3');
  assert.deepEqual(findSavedLinks(' ', [], bookmarks, null), []);
});
