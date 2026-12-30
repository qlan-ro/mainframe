import { expect, it } from 'vitest';
import { formatBytes } from '@qlan-ro/mainframe-client-core/format-bytes';
import { pictureFacts, tableFacts } from '../viewer-status';

it.each([
  [410, '0.4 KB'],
  [253952, '248 KB'],
  [1048576, '1.0 MB'],
  [1258291, '1.2 MB'],
])('formats %i bytes as %s', (bytes, label) => {
  expect(formatBytes(bytes)).toBe(label);
});

it('says only what is known of a picture', () => {
  expect(pictureFacts({ w: 804, h: 1740, bytes: 421888 })).toEqual(['804 × 1740', '412 KB']);
  expect(pictureFacts({ bytes: 1024 })).toEqual(['1 KB']);
});

it('counts the rows a filter leaves', () => {
  expect(tableFacts({ rows: 12, cols: 5, shown: 12 })).toEqual(['12 rows', '5 columns']);
  expect(tableFacts({ rows: 12, cols: 1, shown: 3 })).toEqual(['3 of 12 rows', '1 column']);
});
