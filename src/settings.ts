export type Format = 'text' | 'markdown';

export interface DestinationFields {
  name: string;
  url: string;
  parameter: string;
  format: Format;
}

export interface Destination extends DestinationFields {
  id: string;
}

export interface Settings {
  version: 1;
  destinations: Destination[];
}

type Field = keyof DestinationFields;
type ValidationIssue = 'required' | 'absoluteHttpUrl' | 'credentials' | 'format';
type FieldErrors = Partial<Record<Field, ValidationIssue>>;
type ValidationResult = { value: DestinationFields } | { errors: FieldErrors };

export function validateDestination(input: Record<Field, unknown>): ValidationResult {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const url = typeof input.url === 'string' ? input.url.trim() : '';
  const parameter = typeof input.parameter === 'string' ? input.parameter.trim() : '';
  const format = input.format;
  const errors: FieldErrors = {};

  if (!name) errors.name = 'required';
  if (!parameter) errors.parameter = 'required';
  if (format !== 'text' && format !== 'markdown') errors.format = 'format';

  if (!url) {
    errors.url = 'required';
  } else {
    try {
      const parsed = new URL(url);
      const authority = /^https?:\/\/([^\s/\\?#]+)/i.exec(url)?.[1];
      if (!authority || /[\t\r\n]/.test(url) || !parsed.hostname) {
        errors.url = 'absoluteHttpUrl';
      } else if (authority.includes('@') || parsed.username || parsed.password) {
        errors.url = 'credentials';
      }
    } catch {
      errors.url = 'absoluteHttpUrl';
    }
  }

  if (Object.keys(errors).length || (format !== 'text' && format !== 'markdown')) {
    return { errors };
  }
  return { value: { name, url, parameter, format } };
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
    const { id, name, url, parameter, format } = destination;
    const result = validateDestination({ name, url, parameter, format });
    if ('errors' in result) throw new Error('Invalid destination');
    ids.add(id);
    return { id, ...result.value };
  });
  return { version: 1, destinations };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function buildDestinationUrl(destination: Pick<Destination, 'url' | 'parameter'>, selection: string): string {
  const url = new URL(destination.url);
  url.searchParams.set(destination.parameter, selection);
  return url.href;
}
