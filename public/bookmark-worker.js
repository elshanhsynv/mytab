// Only the running worker retains the snapshot. Sharing the promise also
// coalesces simultaneous requests from newly opened tabs.
let snapshot;
const api = chrome.bookmarks;
for (const event of [
  api.onCreated, api.onRemoved, api.onChanged, api.onMoved,
  api.onChildrenReordered, api.onImportBegan, api.onImportEnded,
]) {
  event.addListener(() => { snapshot = undefined; });
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message !== 'bookmark-tree' || sender.id !== chrome.runtime.id) return;

  snapshot ??= api.getTree().then(tree =>
    JSON.stringify(tree, ['id', 'index', 'title', 'url', 'dateAdded', 'children'])
  );
  const request = snapshot;
  request.then(
    // An intervening mutation invalidates even a read already in flight.
    data => respond(request === snapshot ? data : null),
    () => {
      if (request === snapshot) snapshot = undefined;
      respond(null);
    },
  );
  return true;
});
