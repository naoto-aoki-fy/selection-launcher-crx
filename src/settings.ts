export type Format = 'text' | 'markdown';

interface CommonFields {
  name: string;
  format: Format;
}

interface LegacyFields extends CommonFields {
  url: string;
  parameter: string;
}

interface TemplateFields extends CommonFields {
  urlTemplate: string;
}

export type DestinationFields = LegacyFields | TemplateFields;
export type Destination = DestinationFields & { id: string };
type DestinationLocation = Pick<LegacyFields, 'url' | 'parameter'> | Pick<TemplateFields, 'urlTemplate'>;

export interface Settings {
  version: 1;
  destinations: Destination[];
}

type Field = keyof LegacyFields | keyof TemplateFields;
type ValidationIssue = 'required' | 'absoluteHttpUrl' | 'credentials' | 'format'
  | 'missingPlaceholder' | 'authorityPlaceholder';
type FieldErrors = Partial<Record<Field, ValidationIssue>>;
type ValidationResult = { value: DestinationFields } | { errors: FieldErrors };
type DestinationInput = Record<keyof LegacyFields, unknown> | Record<keyof TemplateFields, unknown>;

const placeholders = /\{(?:text|textEncoded)\}/g;

function trim(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function validateDestination(input: DestinationInput): ValidationResult {
  const name = trim(input.name);
  const format = input.format;
  const errors: FieldErrors = {};

  if (!name) errors.name = 'required';
  if (format !== 'text' && format !== 'markdown') errors.format = 'format';

  let location: DestinationLocation;
  if ('urlTemplate' in input) {
    const urlTemplate = trim(input.urlTemplate);
    const issue = validateUrl(urlTemplate, true);
    if (issue) errors.urlTemplate = issue;
    location = { urlTemplate };
  } else {
    const url = trim(input.url);
    const parameter = trim(input.parameter);
    const issue = validateUrl(url, false);
    if (issue) errors.url = issue;
    if (!parameter) errors.parameter = 'required';
    location = { url, parameter };
  }

  if (Object.keys(errors).length || (format !== 'text' && format !== 'markdown')) {
    return { errors };
  }
  return { value: { name, ...location, format } };
}

function validateUrl(url: string, template: boolean): ValidationIssue | undefined {
  if (!url) return 'required';
  const authority = /^https?:\/\/([^\s/\\?#]+)/i.exec(url)?.[1];
  if (!authority || /[\t\r\n]/.test(url)) return 'absoluteHttpUrl';
  if (authority.includes('@')) return 'credentials';
  if (template && authority.match(placeholders)) return 'authorityPlaceholder';
  try {
    const parsed = new URL(url);
    if (!parsed.hostname) return 'absoluteHttpUrl';
    if (parsed.username || parsed.password) return 'credentials';
  } catch {
    return 'absoluteHttpUrl';
  }
  if (template && !url.match(placeholders)) return 'missingPlaceholder';
}

export function parseSettings(raw: unknown): Settings {
  if (raw === undefined) return { version: 1, destinations: [] };
  if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.destinations)) {
    throw new Error('Unsupported settings schema');
  }
  const ids = new Set<string>();
  const destinations = raw.destinations.map((destination: unknown): Destination => {
    if (!isRecord(destination) || typeof destination.id !== 'string' ||
        !destination.id || ids.has(destination.id)) {
      throw new Error('Invalid destination ID');
    }
    const { id, name, url, parameter, urlTemplate, format } = destination;
    const result = validateDestination('urlTemplate' in destination
      ? { name, urlTemplate, format }
      : { name, url, parameter, format });
    if ('errors' in result) throw new Error('Invalid destination');
    ids.add(id);
    return { id, ...result.value };
  });
  return { version: 1, destinations };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function getDestinationTemplate(destination: DestinationLocation): string {
  if ('urlTemplate' in destination) return destination.urlTemplate;

  const url = new URL(destination.url);
  url.searchParams.set(destination.parameter, '');
  const target = new URLSearchParams([[destination.parameter, '']]).toString();
  url.search = url.search.slice(1).split('&').map((entry) =>
    entry === target ? `${entry}{textEncoded}` : entry,
  ).join('&');
  if (url.hash.match(placeholders)) {
    url.hash = url.hash.replace(placeholders, (token) => encodeURIComponent(token));
  }
  return url.href;
}

export function buildDestinationUrl(destination: DestinationLocation, selection: string): string {
  if ('urlTemplate' in destination) {
    let encoded: string | undefined;
    const expanded = destination.urlTemplate.replace(placeholders, (token) =>
      token === '{text}' ? selection : (encoded ??= encodeURIComponent(selection)),
    );
    return new URL(expanded).href;
  }

  const url = new URL(destination.url);
  url.searchParams.set(destination.parameter, selection);
  return url.href;
}
