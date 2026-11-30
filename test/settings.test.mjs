import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDestinationUrl, parseSettings, validateDestination } from '../dist/settings.js';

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
