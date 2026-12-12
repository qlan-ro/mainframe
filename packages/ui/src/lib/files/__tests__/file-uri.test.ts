import { expect, it } from 'vitest';
import { fileUriToPath, pathToFileUri } from '../file-uri';

it('round-trips spaces, # and ? through the encoded URI', () => {
  const path = '/Users/me/My Project/C# notes/a?.ts';
  const uri = 'file:///Users/me/My%20Project/C%23%20notes/a%3F.ts';
  expect(pathToFileUri(path)).toBe(uri);
  expect(fileUriToPath(uri)).toBe(path);
});

it.each([
  ['a literal # in the path', 'file:///x/C#/a.cs', '/x/C#/a.cs'],
  ['a malformed percent-escape', 'file:///x/100%/a.ts', '/x/100%/a.ts'],
  ['a localhost authority', 'file://localhost/x/a.ts', '/x/a.ts'],
  ['a plain path', '/x/my file.ts', '/x/my file.ts'],
])('reads %s', (_name, uri, path) => {
  expect(fileUriToPath(uri)).toBe(path);
});
