import { buildDestinationUrl } from './settings.js';
import { readSettings, SETTINGS_KEY } from './storage.js';

const ROOT_ID = 'launcher';
const SETTINGS_ID = 'settings';
const DESTINATION_PREFIX = 'destination:';
const CHROME_URL_LIMIT = 2 * 1024 * 1024;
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
  void handleClick(info, tab?.id).catch(() => showError('settings')).catch(() => {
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

  const url = buildDestinationUrl(destination, destination.format === 'markdown' ? markdown ?? text : text);
  // Chromium's navigation IPC silently clears URLs above this limit.
  if (url.length > CHROME_URL_LIMIT) {
    await showError('length');
    return;
  }
  try {
    await chrome.tabs.create({ url });
  } catch (error) {
    // Chrome's raw error can contain the complete URL and selected text.
    const message = error instanceof Error ? error.message : '';
    const reason = /too long|exceeds?.*length/i.test(message) ? 'length'
      : /invalid url/i.test(message) ? 'url'
      : 'tab';
    await showError(reason);
  }
}

async function showError(reason: ErrorReason): Promise<void> {
  await chrome.tabs.create({ url: chrome.runtime.getURL(`error.html?reason=${reason}`) });
}
