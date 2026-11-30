import { getDestinationTemplate, validateDestination, type Destination } from './settings.js';
import { readSettings, SETTINGS_KEY, updateDestinations } from './storage.js';

const list = document.querySelector<HTMLOListElement>('#destinations')!;
const empty = document.querySelector<HTMLElement>('#empty')!;
const add = document.querySelector<HTMLButtonElement>('#add')!;
const editor = document.querySelector<HTMLElement>('#editor')!;
const editorTitle = document.querySelector<HTMLElement>('#editor-title')!;
const form = document.querySelector<HTMLFormElement>('#destination-form')!;
const fieldset = document.querySelector<HTMLFieldSetElement>('#fields')!;
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!;
const status = document.querySelector<HTMLElement>('#status')!;
const fields = {
  name: document.querySelector<HTMLInputElement>('#name')!,
  urlTemplate: document.querySelector<HTMLInputElement>('#url-template')!,
  format: document.querySelector<HTMLSelectElement>('#format')!,
};
const fieldNames = ['name', 'urlTemplate', 'format'] as const;
const messages = {
  required: '入力してください。',
  absoluteHttpUrl: 'http:// または https:// で始まる有効な URL を入力してください。',
  credentials: 'ユーザー名やパスワードを含まない URL を入力してください。',
  missingPlaceholder: '{text} または {textEncoded} を URL に含めてください。',
  authorityPlaceholder: 'ホスト名やポートにプレースホルダーは使用できません。',
  format: '送信形式を選択してください。',
};
const formatLabels = { text: 'プレーンテキスト', markdown: 'Markdown' };

let editing: Destination | undefined;
let busy = false;
let refreshVersion = 0;
type RowAction = 'up' | 'down' | 'edit' | 'delete';

function setStatus(message: string, error = false): void {
  status.textContent = message;
  status.dataset.error = String(error);
}

function makeButton(
  destination: Destination, action: RowAction, label: string, run: () => void, disabled = false,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.dataset.action = action;
  button.setAttribute('aria-label', `${destination.name}：${label}`);
  button.disabled = disabled;
  button.addEventListener('click', () => {
    if (!busy) run();
  });
  return button;
}

function render(destinations: Destination[]): void {
  const active = document.activeElement?.closest<HTMLButtonElement>('#destinations button');
  const activeId = active?.closest('li')?.dataset.id;
  const activeAction = active?.dataset.action as RowAction | undefined;
  const rows = destinations.map((destination, index) => {
    const row = document.createElement('li');
    row.className = 'destination';
    row.dataset.id = destination.id;

    const info = document.createElement('div');
    info.className = 'destination-info';
    const name = document.createElement('strong');
    name.textContent = destination.name;
    const details = document.createElement('p');
    details.className = 'destination-details';
    details.textContent = `${getDestinationTemplate(destination)} · ${formatLabels[destination.format]}`;
    info.append(name, details);

    const actions = document.createElement('div');
    actions.className = 'buttons';
    actions.append(
      makeButton(destination, 'up', '上へ', () => void move(destination.id, -1), index === 0),
      makeButton(destination, 'down', '下へ', () => void move(destination.id, 1), index === destinations.length - 1),
      makeButton(destination, 'edit', '編集', () => openEditor(destination)),
      makeButton(destination, 'delete', '削除', () => void remove(destination)),
    );
    row.append(info, actions);
    return row;
  });
  list.replaceChildren(...rows);
  empty.hidden = destinations.length !== 0;
  add.disabled = false;
  if (activeId && activeAction) focusRow(activeId, activeAction);
}

function focusRow(id: string, action: RowAction): void {
  const row = [...list.children].find((item) => (item as HTMLElement).dataset.id === id);
  const preferred = row?.querySelector<HTMLButtonElement>(`button[data-action="${action}"]:enabled`);
  (preferred ?? row?.querySelector<HTMLButtonElement>('button:enabled') ?? add).focus();
}

async function refresh(): Promise<void> {
  const version = ++refreshVersion;
  try {
    const { destinations } = await readSettings();
    if (version === refreshVersion) render(destinations);
  } catch {
    if (version === refreshVersion) {
      setStatus('設定を読み込めませんでした。ページを再読み込みしてください。', true);
    }
  }
}

function clearErrors(): void {
  for (const field of fieldNames) {
    fields[field].removeAttribute('aria-invalid');
    document.getElementById(`${fields[field].id}-error`)!.hidden = true;
  }
}

function openEditor(destination?: Destination): void {
  form.reset();
  clearErrors();
  setStatus('');
  editing = destination;
  editorTitle.textContent = destination ? '送信先を編集' : '送信先を追加';
  fields.name.value = destination?.name ?? '';
  fields.urlTemplate.value = destination ? getDestinationTemplate(destination) : '';
  fields.format.value = destination?.format ?? 'text';
  editor.hidden = false;
  fields.name.focus();
}

function closeEditor(): void {
  editor.hidden = true;
  if (editing) focusRow(editing.id, 'edit');
  else add.focus();
  editing = undefined;
}

async function persist(update: (destinations: Destination[]) => void, message: string): Promise<boolean> {
  busy = true;
  fieldset.disabled = true;
  try {
    await updateDestinations(update);
    await refresh();
    setStatus(message);
    return true;
  } catch {
    setStatus('変更を保存できませんでした。送信先の一覧を確認して、もう一度お試しください。', true);
    return false;
  } finally {
    busy = false;
    fieldset.disabled = false;
  }
}

async function move(id: string, offset: -1 | 1): Promise<void> {
  const moved = await persist((destinations) => {
    const from = destinations.findIndex((item) => item.id === id);
    if (from < 0) throw new Error('Destination no longer exists');
    const to = from + offset;
    if (to >= 0 && to < destinations.length) {
      [destinations[from], destinations[to]] = [destinations[to], destinations[from]];
    }
  }, '表示順を変更しました。');
  if (moved) focusRow(id, offset === -1 ? 'up' : 'down');
}

async function remove(destination: Destination): Promise<void> {
  if (!confirm(`「${destination.name}」を削除しますか？`)) return;
  const removed = await persist((destinations) => {
    const index = destinations.findIndex((item) => item.id === destination.id);
    if (index >= 0) destinations.splice(index, 1);
  }, '送信先を削除しました。');
  if (removed) {
    if (editing?.id === destination.id) closeEditor();
    add.focus();
  }
}

async function save(): Promise<void> {
  if (busy) return;
  clearErrors();
  const name = fields.name.value;
  const urlTemplate = fields.urlTemplate.value.trim();
  const format = fields.format.value;
  const result = editing && 'parameter' in editing && urlTemplate === getDestinationTemplate(editing)
    ? validateDestination({ name, url: editing.url, parameter: editing.parameter, format })
    : validateDestination({ name, urlTemplate, format });
  if ('errors' in result) {
    let firstInvalid: HTMLInputElement | HTMLSelectElement | undefined;
    for (const field of fieldNames) {
      const error = result.errors[field];
      if (!error) continue;
      const message = document.getElementById(`${fields[field].id}-error`)!;
      message.textContent = messages[error];
      message.hidden = false;
      fields[field].setAttribute('aria-invalid', 'true');
      firstInvalid ??= fields[field];
    }
    firstInvalid?.focus();
    return;
  }

  const id = editing?.id;
  const saved = await persist((destinations) => {
    if (id === undefined) {
      destinations.push({ id: crypto.randomUUID(), ...result.value });
    } else {
      const index = destinations.findIndex((item) => item.id === id);
      if (index < 0) throw new Error('Destination no longer exists');
      destinations[index] = { id, ...result.value };
    }
  }, '送信先を保存しました。');
  if (saved) closeEditor();
}

add.addEventListener('click', () => {
  if (!busy) openEditor();
});
cancel.addEventListener('click', closeEditor);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void save();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && SETTINGS_KEY in changes) void refresh();
});
void refresh();
