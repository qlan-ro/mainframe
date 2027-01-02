import { expect, it } from 'vitest';
import { createNoteLocator } from '../locate-note';

const FILE = 'a\n}\nb\n}\nc\n';

it.each([
  ['the same text', [4, 4], FILE, ['here', 4, 4]],
  ['lines added above', [4, 4], `x\ny\n${FILE}`, ['here', 6, 6]],
  ['a line removed above, the same line elsewhere', [4, 4], 'a\nb\n}\nc\n', ['here', 3, 3]],
  ['lines added below', [2, 2], `${FILE}z\n`, ['here', 2, 2]],
  ['a line added right above', [3, 3], 'a\n}\nnew\nb\n}\nc\n', ['here', 4, 4]],
  ['its own line edited', [3, 3], 'top\na\n}\nb2\n}\nc\n', ['changed', 4, 4]],
  ['its line removed', [3, 3], 'a\n}\n}\nc\n', ['gone', 3, 3]],
  ['part of its lines removed', [3, 5], 'a\n}\nb\n}\n', ['changed', 3, 5]],
  ['a line added inside its range', [3, 5], 'a\n}\nb\nnew\n}\nc\n', ['changed', 3, 5]],
  ['the last line of the file removed', [2, 2], 'a', ['gone', 2, 2], 'a\nb'],
  ['the file deleted', [2, 2], '', ['gone', 2, 2]],
  ['other line endings only', [3, 3], FILE.split('\n').join('\r\n'), ['here', 3, 3]],
])('with %s', (_name, [startLine, endLine], current, expected, source = FILE) => {
  const found = createNoteLocator(current)({ source, startLine: startLine!, endLine: endLine! });
  expect([found.state, found.startLine, found.endLine]).toEqual(expected);
});
