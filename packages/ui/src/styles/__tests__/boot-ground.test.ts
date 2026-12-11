import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(__dirname, '../../..', path), 'utf8');

/** The first value `--sidebar` takes in a block of globals.css opened by `selector`. */
function sidebarIn(selector: string): string {
  const css = read('src/styles/globals.css');
  return /--sidebar:\s*(#[0-9a-f]{6})/i.exec(css.slice(css.indexOf(`${selector} {`)))![1]!.toLowerCase();
}

it('the first frame, before any CSS or script of the app has run, paints the shell ground of the stored theme', () => {
  const html = read('index.html');
  const light = sidebarIn(':root');
  const dark = sidebarIn('.dark');
  expect(html).toMatch(new RegExp(`html,\\s*body\\s*{\\s*background:\\s*${light}`, 'i'));
  expect(html).toMatch(new RegExp(`html\\.dark,\\s*html\\.dark body\\s*{\\s*background:\\s*${dark}`, 'i'));
  const conf = JSON.parse(read('../app-tauri/src-tauri/tauri.conf.json')) as {
    app: { windows: { backgroundColor: string }[] };
  };
  expect(conf.app.windows[0]!.backgroundColor.toLowerCase(), 'the window colour').toBe(light);

  // External and same-origin, so the CSP allows it.
  expect(html).toMatch(/<script src="\.\/boot-theme\.js"><\/script>/);
  expect(read('public/boot-theme.js')).toContain("localStorage.getItem('mf-theme')");
});
