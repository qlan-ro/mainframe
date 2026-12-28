import { expect, it } from 'vitest';
import { formatBytes, pictureStatus, tableStatus } from '../viewer-status';

it.each([
  [410, '0.4 KB'],
  [253952, '248 KB'],
  [1048576, '1.0 MB'],
  [1258291, '1.2 MB'],
])('formats %i bytes as %s', (bytes, label) => {
  expect(formatBytes(bytes)).toBe(label);
});

it('says only what is known of a picture', () => {
  expect(pictureStatus({ w: 804, h: 1740, bytes: 421888, scale: 0.172 })).toBe('804×1740, 412 KB, 17%');
  expect(pictureStatus({ bytes: 1024 })).toBe('1 KB');
});

it('counts the rows a filter leaves', () => {
  expect(tableStatus({ rows: 12, cols: 5, shown: 12 })).toBe('12 rows, 5 columns');
  expect(tableStatus({ rows: 12, cols: 1, shown: 3 })).toBe('3 of 12 rows, 1 column');
});
