// Only the worker publishes snapshots. A tab may finish reading the tree after
// another tab has edited it, or even after Chrome has restarted this worker.
const session = chrome.storage?.session;
const key = 'mytab_bookmark_snapshot';
let version;
let snapshot; // undefined before restore, null on a miss, otherwise serialized JSON
let restoring;
let pending;

// The first tab reads directly. Bound the wait if it closes before publishing
// or its idle callback never runs. A timeout lets followers read directly.
const MAX_WAIT_MS = 1250;
function releaseReaders() {
  if (!pending) return;
  clearTimeout(pending.timer);
  pending.resolve();
  pending = undefined;
}

function invalidate() {
  version = undefined;
  releaseReaders();
  if (snapshot === null) return;
  snapshot = null;
  void session?.remove(key)
    .catch(() => session.set({ [key]: null }))
    .catch(error => console.error('Could not invalidate bookmark snapshot', error));
}

const api = chrome.bookmarks;
for (const event of [
  api.onCreated, api.onRemoved, api.onChanged, api.onMoved,
  api.onChildrenReordered, api.onImportBegan, api.onImportEnded,
]) {
  event.addListener(invalidate);
}

async function read() {
  if (snapshot === undefined) {
    // Tabs opened together can share the same large session read.
    restoring ??= session?.get(key).catch(() => null);
    const saved = await restoring;
    restoring = undefined;
    // A concurrent change or publication takes precedence over session storage.
    if (snapshot === undefined) snapshot = saved?.[key] ?? null;
  }
  if (snapshot !== null) return snapshot;
  if (!version) {
    // Issue one token per requested generation, even during large imports.
    version = crypto.randomUUID();
    let resolve;
    const ready = new Promise(done => { resolve = done; });
    pending = { ready, resolve, timer: setTimeout(releaseReaders, MAX_WAIT_MS) };
  } else if (pending) {
    await pending.ready;
    // On invalidation, retry against the new generation.
    if (!version) return read();
  }
  return snapshot ?? { version };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message === 'bookmark-tree') {
    read().then(respond, () => respond(null));
    return true;
  }
  if (message?.type === 'publish-bookmarks' && version && message.version === version &&
      snapshot === null && typeof message.tree === 'string') {
    snapshot = message.tree;
    releaseReaders();
    // A tree above the session quota is still usable until the worker sleeps.
    void session?.set({ [key]: snapshot }).catch(() => {});
  }
});
