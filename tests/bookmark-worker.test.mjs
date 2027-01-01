import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../public/bookmark-worker.js', import.meta.url), 'utf8');
const changes = [
  'onCreated', 'onRemoved', 'onChanged', 'onMoved',
  'onChildrenReordered', 'onImportBegan', 'onImportEnded',
];

function worker(session) {
  const events = {};
  const event = name => ({ addListener(fn) { events[name] = fn; } });
  const bookmarks = {};
  for (const name of changes) bookmarks[name] = event(name);
  const runtime = { id: 'test', onMessage: event('message') };
  runInNewContext(source, { chrome: { bookmarks, runtime, storage: { session } }, crypto, console });
  const read = () => new Promise(resolve => events.message('bookmark-tree', runtime, resolve));
  const publish = (version, tree) => events.message({ type: 'publish-bookmarks', version, tree }, runtime);
  return { events, read, publish };
}

function memory() {
  const values = {};
  return {
    async get() { return { ...values }; },
    async set(data) { Object.assign(values, data); },
    async remove(key) { delete values[key]; },
  };
}

test('each bookmark event invalidates the session even when it wakes the worker', async () => {
  const session = memory();
  for (const name of changes) {
    const current = worker(session);
    const { version } = await current.read();
    assert.ok(version);
    current.publish(version, 'before');
    assert.equal(await worker(session).read(), 'before');
    worker(session).events[name]();
    assert.ok((await worker(session).read()).version);
  }
});

test('late publishers cannot overwrite a newer snapshot after an edit or a restart', async () => {
  const session = memory();
  const current = worker(session);
  const { version } = await current.read();
  current.events.onChanged();
  current.publish(version, 'stale');
  const next = (await current.read()).version;
  assert.ok(next);
  assert.notEqual(next, version);
  const restarted = worker(session);
  const fresh = await restarted.read();
  restarted.publish(next, 'stale');
  restarted.publish(fresh.version, 'fresh');
  restarted.publish(version, 'stale');
  assert.equal(await restarted.read(), 'fresh');
  assert.equal(await worker(session).read(), 'fresh');
});

test('concurrent tabs share a single session restore', async () => {
  let reads = 0;
  const current = worker({
    async get(key) {
      reads++;
      return { [key]: 'saved' };
    },
  });
  const results = await Promise.all(Array.from({ length: 10 }, current.read));
  assert.deepEqual(results, Array(10).fill('saved'));
  assert.equal(reads, 1);
});

test('an edit during session restore discards the old result', async () => {
  const session = memory();
  const old = worker(session);
  old.publish((await old.read()).version, 'old');
  const next = worker(session);
  const pending = next.read();
  const concurrent = next.read();
  next.events.onRemoved();
  assert.ok((await pending).version);
  assert.equal((await concurrent).version, (await pending).version);
});

test('quota failure keeps the live copy and allows a cold read on restart', async () => {
  const session = memory();
  session.set = async () => { throw Error('quota'); };
  const current = worker(session);
  current.publish((await current.read()).version, 'large');
  assert.equal(await current.read(), 'large');
  assert.ok((await worker(session).read()).version);
});
