import { expect, it } from 'vitest';
import { imageMimeForPath, localImagePath } from '../local-image';

it.each([
  ['/tmp/a.png', '/tmp/a.png'],
  ['C:/x/a.png', 'C:/x/a.png'],
  ['C:\\x\\a.png', 'C:\\x\\a.png'],
  ['file:///tmp/my%20pic.png', '/tmp/my pic.png'],
  ['a/b.png', null],
  ['~/a.png', null],
  ['https://x.com/a.png', null],
  ['data:image/png;base64,AAA', null],
  ['', null],
])('localImagePath("%s") is %s', (src, path) => {
  expect(localImagePath(src)).toBe(path);
});

it.each([
  ['/a/b.PNG', 'image/png'],
  ['/a/b.jpeg', 'image/jpeg'],
  ['/a/b.webp', 'image/webp'],
  ['/a/b.svg', 'image/svg+xml'],
  ['/a/b.pdf', null],
  ['/a/b', null],
])('imageMimeForPath("%s") is %s', (path, mime) => {
  expect(imageMimeForPath(path)).toBe(mime);
});
