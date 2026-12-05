import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '../../packages/e2e/node_modules/@playwright/test/index.mjs';

const suffix = '.dc.html';
const [baseline, fresh, baselineImages] = process.argv.slice(2);

async function render(page, file, output, stem, mode) {
  const html = await readFile(file, 'utf8');
  await page.setContent(
    html
      .replaceAll('{{mode}}', mode)
      .replace(
        '<head>',
        `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`,
      ),
  );
  const crops = page.locator('.dcb-crop[data-state]:has(> .dcb-frame)');
  for (const crop of await crops.all()) {
    const state = await crop.getAttribute('data-state');
    if (!/^[\w-]+$/.test(state ?? '')) throw new Error('Invalid capture state in ' + stem);
    const viewport = await crop.evaluate((element) => {
      element.style.zIndex = '1';
      element.style.left = '0';
      element.style.top = '0';
      const frame = element.querySelector('.dcb-frame');
      return { width: frame.offsetWidth, height: frame.offsetHeight };
    });
    try {
      await page.setViewportSize(viewport);
      await page.evaluate(() => document.fonts.ready);
      await crop.screenshot({
        path: join(output, stem + '.' + state + '.board-' + mode + '.png'),
        animations: 'disabled',
      });
    } finally {
      await crop.evaluate((element) => {
        element.style.display = 'none';
      });
    }
  }
}

async function main() {
  const originals = new Set(await readdir(baseline));
  const boards = (await readdir(fresh)).filter((file) => file.endsWith(suffix) && originals.has(file));
  await mkdir(baselineImages, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', deviceScaleFactor: 1 });
    await page.mouse.move(-1, -1);
    for (const file of boards) {
      const stem = file.slice(0, -suffix.length);
      for (const mode of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: mode });
        await render(page, join(baseline, file), baselineImages, stem, mode);
        await render(page, join(fresh, file), fresh, stem, mode);
      }
    }
  } finally {
    await browser.close();
  }
}

await main();
