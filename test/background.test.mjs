import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';

const destination = {
  id: 'search',
  name: 'Search',
  url: 'https://example.com/search',
  parameter: 'q',
  format: 'text',
};
const source = { id: 10, windowId: 20, index: 2, groupId: -1 };
const destinationUrl = 'https://example.com/search?q=selected';

async function setup(t, { groupId = -1, format = 'text' } = {}) {
  let onClicked;
  const ignoreEvent = { addListener() {} };
  const chrome = {
    contextMenus: { onClicked: { addListener(listener) { onClicked = listener; } } },
    runtime: {
      onInstalled: ignoreEvent,
      onStartup: ignoreEvent,
      getURL: (path) => `chrome-extension://launcher/${path}`,
      openOptionsPage: t.mock.fn(async () => {}),
    },
    storage: {
      onChanged: ignoreEvent,
      local: { get: t.mock.fn(async () => ({
        selectionLauncher: { version: 1, destinations: [{ ...destination, format }] },
      })) },
    },
    scripting: { executeScript: t.mock.fn() },
    tabs: {
      get: t.mock.fn(async () => source),
      query: t.mock.fn(async () => []),
      create: t.mock.fn(async () => ({ id: 30, groupId })),
      group: t.mock.fn(async () => {}),
      ungroup: t.mock.fn(async () => {}),
    },
  };
  globalThis.chrome = chrome;
  t.after(() => { delete globalThis.chrome; });
  await import(`../dist/background.js?${encodeURIComponent(t.name)}`);

  return {
    chrome,
    async click(info = {}, tab = source) {
      onClicked({ menuItemId: 'destination:search', selectionText: 'selected', ...info }, tab);
      await setImmediate();
    },
  };
}

const args = (mock) => mock.mock.calls.map(({ arguments: args }) => args);

test('opens a destination immediately to the right of an ungrouped source', async (t) => {
  const { chrome, click } = await setup(t);
  await click();
  assert.deepEqual(args(chrome.tabs.get), [[source.id]]);
  assert.deepEqual(args(chrome.tabs.create), [[{ url: destinationUrl, windowId: 20, index: 3 }]]);
  assert.deepEqual(args(chrome.tabs.group), []);
  assert.deepEqual(args(chrome.tabs.ungroup), []);
});

test('pins the destination when inserting it between two pinned tabs', async (t) => {
  const { chrome, click } = await setup(t);
  chrome.tabs.get.mock.mockImplementation(async () => ({ ...source, pinned: true }));
  chrome.tabs.query.mock.mockImplementation(async () => [{ id: 11, index: 3, pinned: true }]);
  await click();
  assert.deepEqual(args(chrome.tabs.query), [[{ windowId: 20, index: 3, pinned: true }]]);
  assert.deepEqual(args(chrome.tabs.create), [[{ url: destinationUrl, windowId: 20, index: 3, pinned: true }]]);
});

test('opens an unpinned destination directly after the last pinned tab', async (t) => {
  const { chrome, click } = await setup(t);
  chrome.tabs.get.mock.mockImplementation(async () => ({ ...source, pinned: true }));
  await click();
  assert.deepEqual(args(chrome.tabs.query), [[{ windowId: 20, index: 3, pinned: true }]]);
  assert.deepEqual(args(chrome.tabs.create), [[{ url: destinationUrl, windowId: 20, index: 3 }]]);
});

test('keeps membership when Chrome inserts the new tab in the middle of the source group', async (t) => {
  const { chrome, click } = await setup(t, { groupId: 5 });
  chrome.tabs.get.mock.mockImplementation(async () => ({ ...source, groupId: 5 }));
  await click();
  assert.deepEqual(args(chrome.tabs.create), [[{ url: destinationUrl, windowId: 20, index: 3 }]]);
  assert.deepEqual(args(chrome.tabs.group), []);
  assert.deepEqual(args(chrome.tabs.ungroup), []);
});

test('joins the source group when Chrome creates an ungrouped tab at its end', async (t) => {
  const { chrome, click } = await setup(t);
  chrome.tabs.get.mock.mockImplementation(async () => ({ ...source, groupId: 5 }));
  await click();
  assert.deepEqual(args(chrome.tabs.create), [[{ url: destinationUrl, windowId: 20, index: 3 }]]);
  assert.deepEqual(args(chrome.tabs.group), [[{ tabIds: 30, groupId: 5 }]]);
});

test('removes the new tab from any group Chrome assigned beside an ungrouped source', async (t) => {
  const { chrome, click } = await setup(t, { groupId: 5 });
  await click();
  assert.deepEqual(args(chrome.tabs.create), [[{ url: destinationUrl, windowId: 20, index: 3 }]]);
  assert.deepEqual(args(chrome.tabs.ungroup), [[30]]);
});

test('reads the source window, position, and group after waiting for Markdown', async (t) => {
  const { chrome, click } = await setup(t, { format: 'markdown' });
  let finishMarkdown;
  chrome.scripting.executeScript.mock.mockImplementation(() => new Promise((resolve) => {
    finishMarkdown = resolve;
  }));
  await click();
  assert.deepEqual(args(chrome.tabs.get), []);
  assert.deepEqual(args(chrome.tabs.create), []);

  chrome.tabs.get.mock.mockImplementation(async () => ({ ...source, windowId: 21, index: 4, groupId: 6 }));
  finishMarkdown([{ result: { text: 'selected', markdown: '**selected**' } }]);
  await setImmediate();
  assert.deepEqual(args(chrome.tabs.get), [[source.id]]);
  assert.deepEqual(args(chrome.tabs.create), [[
    { url: 'https://example.com/search?q=**selected**', windowId: 21, index: 5 },
  ]]);
  assert.deepEqual(args(chrome.tabs.group), [[{ tabIds: 30, groupId: 6 }]]);
});

test('uses Chrome default placement when the source tab is closed', async (t) => {
  const { chrome, click } = await setup(t);
  chrome.tabs.get.mock.mockImplementation(async () => { throw new Error('No tab'); });
  await click();
  assert.deepEqual(args(chrome.tabs.create), [[{ url: destinationUrl }]]);
  assert.deepEqual(args(chrome.tabs.group), []);
});

test('keeps a single opened tab when adding it to the group fails', async (t) => {
  const { chrome, click } = await setup(t);
  chrome.tabs.get.mock.mockImplementation(async () => ({ ...source, groupId: 5 }));
  chrome.tabs.group.mock.mockImplementation(async () => { throw new Error('No group'); });
  await click();
  assert.equal(chrome.tabs.group.mock.callCount(), 1);
  assert.deepEqual(args(chrome.tabs.create), [[{ url: destinationUrl, windowId: 20, index: 3 }]]);
});

test('places a navigation error page beside the source and in its group', async (t) => {
  const { chrome, click } = await setup(t);
  chrome.tabs.get.mock.mockImplementation(async () => ({ ...source, groupId: 5 }));
  chrome.tabs.create.mock.mockImplementationOnce(async () => { throw new Error('Invalid URL'); });
  await click();
  assert.deepEqual(args(chrome.tabs.get), [[source.id], [source.id]]);
  assert.deepEqual(args(chrome.tabs.create), [
    [{ url: destinationUrl, windowId: 20, index: 3 }],
    [{ url: 'chrome-extension://launcher/error.html?reason=url', windowId: 20, index: 3 }],
  ]);
  assert.deepEqual(args(chrome.tabs.group), [[{ tabIds: 30, groupId: 5 }]]);
});

test('places a settings error page beside the source', async (t) => {
  const { chrome, click } = await setup(t);
  chrome.storage.local.get.mock.mockImplementation(async () => { throw new Error('Storage unavailable'); });
  await click();
  assert.deepEqual(args(chrome.tabs.create), [
    [{ url: 'chrome-extension://launcher/error.html?reason=settings', windowId: 20, index: 3 }],
  ]);
});

test('opens settings via the options API', async (t) => {
  const { chrome, click } = await setup(t);
  await click({ menuItemId: 'settings' });
  assert.equal(chrome.runtime.openOptionsPage.mock.callCount(), 1);
  assert.deepEqual(args(chrome.tabs.get), []);
  assert.deepEqual(args(chrome.tabs.create), []);
});

test('expands a template with the finalized Markdown selection', async (t) => {
  const { chrome, click } = await setup(t, { format: 'markdown' });
  const { id, name } = destination;
  chrome.storage.local.get.mock.mockImplementation(async () => ({
    selectionLauncher: {
      version: 1,
      destinations: [{ id, name, urlTemplate: 'https://example.com/?q={textEncoded}', format: 'markdown' }],
    },
  }));
  chrome.scripting.executeScript.mock.mockImplementation(async () => [
    { result: { text: 'selected', markdown: '**a/b**' } },
  ]);
  await click();
  assert.deepEqual(args(chrome.tabs.create), [[
    { url: 'https://example.com/?q=**a%2Fb**', windowId: 20, index: 3 },
  ]]);
});

test('shows the existing URL and length errors for template expansion failures', async (t) => {
  const { chrome, click } = await setup(t);
  const { id, name, format } = destination;
  chrome.storage.local.get.mock.mockImplementation(async () => ({
    selectionLauncher: {
      version: 1,
      destinations: [{ id, name, urlTemplate: 'https://example.com/{textEncoded}?q={textEncoded}', format }],
    },
  }));
  await click({ selectionText: '\uD800' });
  await click({ selectionText: 'あ'.repeat(120_000) });
  assert.deepEqual(args(chrome.tabs.create), [
    [{ url: 'chrome-extension://launcher/error.html?reason=url', windowId: 20, index: 3 }],
    [{ url: 'chrome-extension://launcher/error.html?reason=length', windowId: 20, index: 3 }],
  ]);
});
