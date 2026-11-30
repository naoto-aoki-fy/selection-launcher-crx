import { parseSettings, type Destination, type Settings } from './settings.js';

export const SETTINGS_KEY = 'selectionLauncher';

export async function readSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  return parseSettings(stored[SETTINGS_KEY]);
}

export async function updateDestinations(change: (destinations: Destination[]) => void): Promise<void> {
  await navigator.locks.request(SETTINGS_KEY, async () => {
    const settings = await readSettings();
    change(settings.destinations);
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  });
}
