import { chromium } from '../../../../packages/e2e/node_modules/@playwright/test/index.mjs';
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const canvas = fileURLToPath(new URL('../../../../design/canvas/project/', import.meta.url));
const [plan, output] = process.argv.slice(2);
const safe = (name) => typeof name === 'string' && /^[a-zA-Z0-9_-]+$/.test(name);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function restoreScroll(root) {
  for (const el of [root, ...root.querySelectorAll('[data-mf-scrolltop], [data-mf-scrollleft]')]) {
    if (el.dataset.mfScrolltop) el.scrollTop = Number(el.dataset.mfScrolltop);
    if (el.dataset.mfScrollleft) el.scrollLeft = Number(el.dataset.mfScrollleft);
  }
}

async function loadBoard(page, { board, state }) {
  if (!safe(board) || !safe(state)) throw Error('Expected a board and state name');
  const html = await readFile(join(canvas, board + '.dc.html'), 'utf8');
  const legacy = !html.includes('class="dcb-crop"');
  const css = legacy ? await readFile(join(canvas, 'ds/mainframe/components/bundle.css'), 'utf8') : '';
  const csp = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
  const head = `<head><meta http-equiv="Content-Security-Policy" content="${csp}"><style>${css}</style>`;
  await page.setContent(html.replaceAll('{{mode}}', 'light').replace('<head>', () => head));
  const selector = legacy ? `[data-mf-frag="${state}"]` : `.dcb-crop[data-state="${state}"]`;
  const crop = page.locator(selector);
  if ((await crop.count()) !== 1) throw Error(`Expected one ${board} state matching ${selector}`);
  const size = await crop.evaluate((el) => {
    Object.assign(el.style, { left: '0px', top: '0px', zIndex: '1' });
    const frame = el.querySelector(':scope > .dcb-frame') ?? el;
    if (frame !== el) {
      Object.assign(frame.style, { left: '0px', top: '0px' });
      Object.assign(el.style, { width: frame.offsetWidth + 'px', height: frame.offsetHeight + 'px' });
    }
    return { width: frame.offsetWidth, height: frame.offsetHeight };
  });
  await page.setViewportSize(size);
  await page.evaluate(() => document.fonts.ready);
  if (legacy) await crop.evaluate(restoreScroll);
  return crop.screenshot({ animations: 'disabled' });
}

function rectangle(box, width, height, id) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(Number.isSafeInteger)) throw Error('Invalid box for ' + id);
  const [x, y, w, h] = box;
  if (x < 0 || y < 0 || w < 1 || h < 1 || x + w > width || y + h > height) throw Error('Out of bounds for ' + id);
  return { x, y, width: w, height: h };
}

function checkContext(inner, outer, id) {
  if (
    inner.x < outer.x ||
    inner.y < outer.y ||
    inner.x + inner.width > outer.x + outer.width ||
    inner.y + inner.height > outer.y + outer.height ||
    inner.width * inner.height === outer.width * outer.height
  )
    throw Error('Context must surround ' + id);
}

async function save(name, bytes) {
  await writeFile(join(output, name + '.png'), bytes, { flag: 'wx', mode: 0o600 });
  return { file: name + '.png', sha256: hash(bytes) };
}

async function extract(page, png, item) {
  if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw Error('Expected PNG for ' + item.id);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  await page.setViewportSize({ width, height });
  await page.setContent(
    `<!doctype html><body style="margin:0;overflow:hidden"><img style="display:block" src="data:image/png;base64,${png.toString('base64')}">`,
  );
  await page.evaluate(() => document.images[0].decode());
  const views = { window: await save(item.id, png) };
  for (const target of item.targets ?? []) {
    if (!safe(target.id)) throw Error('Invalid target id');
    const name = item.id + '-' + target.id;
    const boxes = {};
    for (const role of ['component', 'context', 'region']) {
      if (target[role] === undefined && role === 'region') continue;
      const clip = rectangle(target[role], width, height, name);
      boxes[role] = clip;
      if (role === 'context') checkContext(boxes.component, clip, name);
      const image = await save(name + '-' + role, await page.screenshot({ clip }));
      views[target.id + '-' + role] = { ...image, clip };
    }
  }
  return { ...item, width, height, views };
}

async function render(browser, item) {
  if (!safe(item.id) || Boolean(item.png) === Boolean(item.board))
    throw Error('Supply an id and one source per window');
  const page = await browser.newPage({
    javaScriptEnabled: false,
    offline: true,
    reducedMotion: 'reduce',
    colorScheme: 'light',
  });
  try {
    await page.route('**/*', (route) => route.abort());
    await page.mouse.move(-1, -1);
    const png = item.png ? await readFile(item.png) : await loadBoard(page, item);
    return await extract(page, png, item);
  } finally {
    await page.close();
  }
}

async function main() {
  if (!plan || !output) throw Error('Usage: node evidence.mjs PLAN.json NEW_OUTPUT_DIR');
  const items = JSON.parse(await readFile(plan, 'utf8'));
  if (!Array.isArray(items) || !items.length) throw Error('Expected a nonempty array');
  await mkdir(output, { mode: 0o700 });
  const browser = await chromium.launch();
  try {
    const records = [];
    for (const item of items) records.push(await render(browser, item));
    await writeFile(join(output, 'index.json'), JSON.stringify(records, null, 2) + '\n', { flag: 'wx' });
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && (await realpath(process.argv[1])) === fileURLToPath(import.meta.url)) await main();
