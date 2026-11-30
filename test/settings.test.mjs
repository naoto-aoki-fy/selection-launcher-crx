import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDestinationUrl, getDestinationTemplate, parseSettings, validateDestination } from '../dist/settings.js';

const fields = {
  name: '検索',
  url: 'https://example.com/search',
  parameter: 'q',
  format: 'text',
};

test('validates and trims destination fields', () => {
  assert.deepEqual(
    validateDestination({ ...fields, name: ' 検索 ', parameter: ' q ', url: ' https://example.com/search ' }),
    { value: fields },
  );
  assert.deepEqual(validateDestination({ ...fields, url: 'http://localhost:3000/' }), {
    value: { ...fields, url: 'http://localhost:3000/' },
  });
  assert.deepEqual(validateDestination({ ...fields, format: 'markdown' }), {
    value: { ...fields, format: 'markdown' },
  });
});

test('reports errors per field', () => {
  assert.deepEqual(validateDestination({ name: ' ', url: '', parameter: null, format: 'html' }), {
    errors: { name: 'required', url: 'required', parameter: 'required', format: 'format' },
  });
});

test('rejects relative URLs, unsupported schemes, missing hosts, and credentials', () => {
  for (const url of [
    '/search', '//example.com', 'https:example.com', 'https:///example.com', 'http://',
    'https://[invalid]', 'https://\nexample.com', 'ftp://example.com', 'file:///tmp/file', 'javascript:alert(1)',
  ]) {
    assert.deepEqual(validateDestination({ ...fields, url }), { errors: { url: 'absoluteHttpUrl' } }, url);
  }
  for (const url of ['https://user@example.com', 'https://:secret@example.com', 'http://user:secret@example.com', 'https://@example.com']) {
    assert.deepEqual(validateDestination({ ...fields, url }), { errors: { url: 'credentials' } }, url);
  }
});

test('reads empty settings and preserves IDs and order for version 1', () => {
  assert.deepEqual(parseSettings(undefined), { version: 1, destinations: [] });
  const settings = {
    version: 1,
    destinations: [
      { id: 'b', ...fields, name: 'Second' },
      { id: 'a', ...fields, format: 'markdown' },
    ],
  };
  assert.deepEqual(parseSettings(settings), settings);
  assert.throws(() => parseSettings({ version: 2, destinations: [] }), /schema/);
  assert.throws(() => parseSettings({ ...settings, destinations: [settings.destinations[0], settings.destinations[0]] }), /ID/);
  assert.throws(() => parseSettings({ ...settings, destinations: [{ ...settings.destinations[0], url: '/search' }] }), /destination/);
});

test('round-trips Japanese, emoji, line breaks, whitespace, and URL punctuation', () => {
  const selection = '  日本語 🧭\r\n次の行\n& + % %2B  ';
  const result = new URL(buildDestinationUrl({ ...fields, parameter: '入力 + %' }, selection));
  assert.equal(result.searchParams.get('入力 + %'), selection);
});

test('replaces all matching parameters and preserves other parameters and the fragment', () => {
  const destination = { ...fields, url: 'https://example.com/search?q=old&keep=%2B&q=older&keep=a+b#section' };
  const result = new URL(buildDestinationUrl(destination, '新しい値'));
  assert.deepEqual([...result.searchParams], [['q', '新しい値'], ['keep', '+'], ['keep', 'a b']]);
  assert.equal(result.hash, '#section');
});

test('does not truncate long selections', () => {
  const selection = 'あ'.repeat(150_000);
  assert.equal(new URL(buildDestinationUrl(fields, selection)).searchParams.get('q'), selection);
});

test('inserts raw selection with its URL syntax and replacement characters intact', () => {
  const destination = { urlTemplate: 'https://example.com/{text}' };
  assert.equal(buildDestinationUrl(destination, 'a/b?$&=+%2F#part@home'),
    'https://example.com/a/b?$&=+%2F#part@home');
});

test('encodes Japanese, emoji, and reserved characters as a single value', () => {
  const selection = '日本語 🧭\r\n /?:#[]@!$&\'()*+,;=%2F';
  const destination = { urlTemplate: 'https://example.com/foobar?q={textEncoded}' };
  const result = new URL(buildDestinationUrl(destination, selection));
  assert.equal(result.href, new URL('https://example.com/foobar?q=' + encodeURIComponent(selection)).href);
  assert.deepEqual([...result.searchParams], [['q', selection]]);
});

test('replaces every placeholder in paths, queries, and fragments in one pass', () => {
  const destination = { urlTemplate: 'https://example.com/{text}/{textEncoded}?q={textEncoded}#{text}-{textEncoded}' };
  const selection = 'a/b{textEncoded}';
  assert.equal(buildDestinationUrl(destination, selection),
    'https://example.com/a/b%7BtextEncoded%7D/a%2Fb%7BtextEncoded%7D?q=a%2Fb%7BtextEncoded%7D#a/b{textEncoded}-a%2Fb%7BtextEncoded%7D');
});

test('validates absolute HTTP(S) templates with at least one placeholder outside the authority', () => {
  for (const urlTemplate of [
    'https://example.com/{text}',
    'https://example.com?q={textEncoded}',
    'http://[::1]:3000#{text}',
  ]) {
    const input = { name: 'Search', urlTemplate, format: 'text' };
    assert.deepEqual(validateDestination({ ...input, urlTemplate: ' ' + urlTemplate + ' ' }), { value: input });
  }
  for (const [urlTemplate, issue] of [
    ['', 'required'],
    ['/search?q={text}', 'absoluteHttpUrl'],
    ['https:///example.com/{text}', 'absoluteHttpUrl'],
    ['https://example.com:99999/{text}', 'absoluteHttpUrl'],
    ['ftp://example.com/{text}', 'absoluteHttpUrl'],
    ['https://example.com/{unknown}', 'missingPlaceholder'],
    ['https://example.com/%7Btext%7D', 'missingPlaceholder'],
    ['https://user:pass@example.com/{text}', 'credentials'],
    ['https://@example.com/{text}', 'credentials'],
    ['https://{text}.example.com/path', 'authorityPlaceholder'],
    ['https://example.com:{textEncoded}/path', 'authorityPlaceholder'],
  ]) {
    assert.deepEqual(validateDestination({ name: 'Search', urlTemplate, format: 'text' }),
      { errors: { urlTemplate: issue } }, urlTemplate);
  }
});

test('loads legacy and template destinations and previews only the legacy target query value', () => {
  const legacy = {
    ...fields,
    id: 'legacy',
    url: 'https://example.com/?q=old&keep=%7BtextEncoded%7D&q=older#literal{text}',
  };
  const template = { id: 'template', name: 'Template', urlTemplate: 'https://example.com/?q={textEncoded}', format: 'text' };
  const settings = { version: 1, destinations: [legacy, template] };
  assert.deepEqual(parseSettings(settings), settings);
  assert.equal(getDestinationTemplate(legacy),
    'https://example.com/?q={textEncoded}&keep=%7BtextEncoded%7D#literal%7Btext%7D');
  assert.equal(getDestinationTemplate(template), template.urlTemplate);
  assert.equal(buildDestinationUrl(legacy, 'a b/c'),
    'https://example.com/?q=a+b%2Fc&keep=%7BtextEncoded%7D#literal{text}');
  assert.equal(buildDestinationUrl(template, 'a b/c'), 'https://example.com/?q=a%20b%2Fc');
});
