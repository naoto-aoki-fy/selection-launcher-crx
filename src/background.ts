import { buildDestinationUrl } from './settings.js';
import { readSettings, SETTINGS_KEY } from './storage.js';

const ROOT_ID = 'launcher';
const SETTINGS_ID = 'settings';
const DESTINATION_PREFIX = 'destination:';
const CHROME_URL_LIMIT = 2 * 1024 * 1024;
const UNGROUPED = -1;
type ErrorReason = 'length' | 'url' | 'tab' | 'settings';

let menuUpdates = Promise.resolve();

function scheduleMenuUpdate(): void {
  menuUpdates = menuUpdates.then(rebuildMenu).catch(() => {
    console.error('Selection Launcher could not update its menu.');
  });
}

chrome.runtime.onInstalled.addListener(scheduleMenuUpdate);
chrome.runtime.onStartup.addListener(scheduleMenuUpdate);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && SETTINGS_KEY in changes) scheduleMenuUpdate();
});

function createMenuItem(properties: chrome.contextMenus.CreateProperties): Promise<void> {
  return new Promise((resolve, reject) => {
    chrome.contextMenus.create(properties, () => {
      if (chrome.runtime.lastError) reject(new Error('Could not create menu item'));
      else resolve();
    });
  });
}

async function rebuildMenu(): Promise<void> {
  const { destinations } = await readSettings();
  await chrome.contextMenus.removeAll();
  if (!destinations.length) {
    await createMenuItem({ id: SETTINGS_ID, title: 'Selection Launcher — 設定を開く', contexts: ['all'] });
    return;
  }

  await createMenuItem({ id: ROOT_ID, title: 'Selection Launcher', contexts: ['all'] });
  for (const { id, name } of destinations) {
    await createMenuItem({
      id: DESTINATION_PREFIX + id,
      parentId: ROOT_ID,
      // Chrome interprets %s in selection menu titles as a text substitution.
      title: name.replaceAll('%s', '%\u200Bs'),
      contexts: ['selection'],
    });
  }
  await createMenuItem({ id: SETTINGS_ID, parentId: ROOT_ID, title: '設定を開く', contexts: ['all'] });
}

interface MarkdownSelection {
  url: string;
  text: string;
  markdown: string;
}

async function readMarkdown(info: chrome.contextMenus.OnClickData, tabId: number): Promise<string | undefined> {
  if (info.editable) return;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [info.frameId ?? 0] },
      files: ['selection.js'],
      world: 'ISOLATED',
    });
    const selection = injection?.result as MarkdownSelection | undefined;
    const sourceUrl = info.frameUrl ?? info.pageUrl;
    // Some Chrome menu entries trim the snapshot and replace line breaks and tabs.
    if (selection?.markdown && (selection.text === info.selectionText ||
        selection.text.trim().replace(/[\n\r\t\u2028\u2029]/g, ' ') === info.selectionText) &&
        (!sourceUrl || selection.url === sourceUrl)) {
      return selection.markdown;
    }
  } catch {
    // Chrome may deny temporary access to restricted pages or cross-origin frames.
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const tabId = tab?.id;
  void handleClick(info, tabId).catch(() => showError('settings', tabId)).catch(() => {
    console.error('Selection Launcher could not open its error page.');
  });
});

async function handleClick(info: chrome.contextMenus.OnClickData, tabId?: number): Promise<void> {
  if (info.menuItemId === SETTINGS_ID) {
    await chrome.runtime.openOptionsPage();
    return;
  }
  if (typeof info.menuItemId !== 'string' || !info.menuItemId.startsWith(DESTINATION_PREFIX)) return;
  const text = info.selectionText;
  if (text === undefined || text === '') return;

  const id = info.menuItemId.slice(DESTINATION_PREFIX.length);
  let destination = (await readSettings()).destinations.find((item) => item.id === id);
  if (!destination) return;

  let markdown: string | undefined;
  if (destination.format === 'markdown' && tabId !== undefined) {
    markdown = await readMarkdown(info, tabId);
    destination = (await readSettings()).destinations.find((item) => item.id === id);
    if (!destination) return;
  }

  let url: string;
  try {
    url = buildDestinationUrl(destination, destination.format === 'markdown' ? markdown ?? text : text);
  } catch {
    await showError('url', tabId);
    return;
  }
  // Chromium's navigation IPC silently clears URLs above this limit.
  if (url.length > CHROME_URL_LIMIT) {
    await showError('length', tabId);
    return;
  }
  try {
    await openTab(url, tabId);
  } catch (error) {
    // Chrome's raw error can contain the complete URL and selected text.
    const message = error instanceof Error ? error.message : '';
    const reason = /too long|exceeds?.*length/i.test(message) ? 'length'
      : /invalid url/i.test(message) ? 'url'
      : 'tab';
    await showError(reason, tabId);
  }
}

async function openTab(url: string, sourceTabId?: number): Promise<void> {
  const source = sourceTabId === undefined ? undefined
    : await chrome.tabs.get(sourceTabId).catch(() => undefined);
  if (!source) {
    await chrome.tabs.create({ url });
    return;
  }

  const { windowId } = source;
  const index = source.index + 1;
  const placement: chrome.tabs.CreateProperties = { url, windowId, index };
  if (source.pinned) {
    // Chrome only allows pinned tabs to be inserted within the pinned section.
    const [nextPinnedTab] = await chrome.tabs.query({ windowId, index, pinned: true });
    if (nextPinnedTab) placement.pinned = true;
  }
  const tab = await chrome.tabs.create(placement);
  if (tab.id === undefined || tab.groupId === source.groupId) return;

  try {
    if (source.groupId === UNGROUPED) {
      await chrome.tabs.ungroup(tab.id);
    } else {
      await chrome.tabs.group({ tabIds: tab.id, groupId: source.groupId });
    }
  } catch {
    // The tab is already open. A group change may fail if the group was closed or moved.
  }
}

async function showError(reason: ErrorReason, tabId?: number): Promise<void> {
  await openTab(chrome.runtime.getURL(`error.html?reason=${reason}`), tabId);
}
