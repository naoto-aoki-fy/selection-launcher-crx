interface TurndownRule {
  filter: string | string[];
  replacement: (content: string, node: HTMLElement) => string;
}

declare const TurndownService: new (options: {
  headingStyle: 'atx';
  codeBlockStyle: 'fenced';
  bulletListMarker: '-';
  preformattedCode: boolean;
  blankReplacement: (content: string, node: HTMLElement & { isBlock: boolean }) => string;
}) => {
  use(plugin: (service: unknown) => void): void;
  addRule(name: string, rule: TurndownRule): void;
  turndown(element: HTMLElement): string;
};
declare const turndownPluginGfm: { gfm(service: unknown): void };

const wrapperTags = new Set([
  'A', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'EM', 'I', 'STRONG', 'B',
  'DEL', 'S', 'STRIKE', 'BLOCKQUOTE', 'CODE', 'PRE', 'LI', 'OL', 'UL',
  'TABLE', 'CAPTION', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD',
]);
const ignoredElements = [
  'script', 'style', 'template', 'noscript', 'iframe', 'object', 'embed',
  'textarea', 'select', 'input:not([type="checkbox"])', '[hidden]',
].join(', ');

function isExcluded(element: Element): boolean {
  if (element.matches(ignoredElements)) return true;
  const style = getComputedStyle(element);
  return style.display === 'none' || style.visibility === 'hidden' ||
    style.visibility === 'collapse' || style.contentVisibility === 'hidden';
}

function cloneSelection(range: Range): HTMLElement | undefined {
  const common = range.commonAncestorContainer;
  const ancestor = common instanceof Element ? common : common.parentElement;
  if (!ancestor || ancestor.getRootNode() !== document) return;
  const parents: Element[] = [];
  for (let parent: Element | null = ancestor; parent; parent = parent.parentElement) {
    if (isExcluded(parent)) return;
    if (wrapperTags.has(parent.tagName)) parents.push(parent);
  }

  const fragment = range.cloneContents();
  const originals = common instanceof Element
    ? [...common.querySelectorAll('*')].filter((element) => range.intersectsNode(element))
    : [];
  const clones = [...fragment.querySelectorAll('*')];
  if (originals.length !== clones.length) return;
  originals.forEach((original, index) => {
    if (isExcluded(original)) clones[index].remove();
  });

  // Work in the template's inert document and never insert the selection into the page.
  const inert = document.createElement('template').content.ownerDocument;
  const container = inert.createElement('div');
  let contents: Node = fragment;
  for (const parent of parents) {
    const wrapper = inert.createElement(parent.localName);
    for (const attribute of parent.attributes) {
      wrapper.setAttribute(attribute.name, attribute.value);
    }
    wrapper.append(contents);
    contents = wrapper;
  }
  container.append(contents);
  return container;
}

function resolveLinks(container: HTMLElement): void {
  for (const element of container.querySelectorAll('a[href], img[src]')) {
    // Tooltip text is not part of the selection.
    element.removeAttribute('title');
    const attribute = element.tagName === 'A' ? 'href' : 'src';
    const value = element.getAttribute(attribute);
    try {
      const url = new URL(value ?? '', document.baseURI);
      const allowed = attribute === 'href' ? ['http:', 'https:', 'mailto:', 'tel:'] : ['http:', 'https:'];
      if (!value?.trim() || !allowed.includes(url.protocol)) {
        element.removeAttribute(attribute);
      } else {
        element.setAttribute(attribute, url.href);
      }
    } catch {
      element.removeAttribute(attribute);
    }
  }
}

function normalizeTables(container: HTMLElement): void {
  const inert = container.ownerDocument;
  for (const table of [...container.querySelectorAll('table')].reverse()) {
    if (table.caption) {
      const caption = inert.createElement('p');
      caption.append(...table.caption.childNodes);
      table.before(caption);
      table.caption.remove();
    }

    const rows = [...table.rows];
    if (!rows.length) {
      table.remove();
      continue;
    }

    if (rows.some((row) => [...row.cells].some((cell) => cell.colSpan > 1 || cell.rowSpan !== 1))) {
      for (const row of rows) {
        const paragraph = inert.createElement('p');
        [...row.cells].forEach((cell, index) => {
          if (index > 0) paragraph.append(' | ');
          paragraph.append(...cell.childNodes);
        });
        table.before(paragraph);
      }
      table.remove();
      continue;
    }

    const columnCount = Math.max(...rows.map((row) => row.cells.length));
    if (!columnCount) {
      table.remove();
      continue;
    }

    // GFM needs one header row. An empty header preserves headerless selections.
    const firstRow = rows[0];
    const hasHeader = firstRow.parentElement?.tagName === 'THEAD' ||
      (firstRow.cells.length > 0 && [...firstRow.cells].every((cell) => cell.tagName === 'TH'));
    const header = inert.createElement('thead');
    const body = inert.createElement('tbody');
    const heading = hasHeader ? rows.shift()! : inert.createElement('tr');
    header.append(heading);
    body.append(...rows);
    table.replaceChildren(header, body);

    for (const row of table.rows) {
      row.replaceChildren(...row.cells);
      while (row.cells.length < columnCount) row.insertCell();
    }
  }
}

function markdownCell(content: string, cell: HTMLElement): string {
  const prefix = cell.previousSibling ? ' ' : '| ';
  return prefix + content.trim().replace(/\s*\n\s*/g, ' ').replaceAll('|', '\\|') + ' |';
}

function markdownCode(_content: string, pre: HTMLElement): string {
  const code = pre.textContent ?? '';
  const runs = [...code.matchAll(/^ {0,3}(`{3,})/gm)];
  const fence = '`'.repeat(runs.reduce((size, run) => Math.max(size, run[1].length + 1), 3));
  const language = pre.querySelector('code')?.className.match(/(?:^|\s)language-([\w+-]+)(?:\s|$)/)?.[1] ?? '';
  return `\n\n${fence}${language}\n${code.replace(/\n$/, '')}\n${fence}\n\n`;
}

function captureSelection(): { url: string; text: string; markdown: string } | undefined {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
  const text = selection.toString();
  if (!text) return;

  const container = cloneSelection(selection.getRangeAt(0));
  if (!container) return;
  resolveLinks(container);
  normalizeTables(container);
  for (const lineBreak of container.querySelectorAll('pre br')) lineBreak.replaceWith('\n');

  const converter = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    preformattedCode: true,
    blankReplacement: (_content, node) => {
      if (node.matches('td, th')) return markdownCell('', node);
      return node.isBlock ? '\n\n' : '';
    },
  });
  converter.use(turndownPluginGfm.gfm);
  converter.addRule('selectionTableCell', { filter: ['td', 'th'], replacement: markdownCell });
  converter.addRule('selectionCodeBlock', { filter: 'pre', replacement: markdownCode });
  return { url: location.href, text, markdown: converter.turndown(container) };
}
