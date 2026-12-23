import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, webkit } from '@playwright/test';
import { hosts } from './hosts.mjs';
import { listen, serve } from './listeners.mjs';
import { frames, hints, peers, requests } from './pages.mjs';

/** Long enough for a peer connection to repeat its first request. */
const SETTLE = 2500;

async function open(browser, preview) {
  const server = await serve(preview);
  const page = await browser.newPage();
  await page.goto(server.url);
  await page.evaluate((report) => globalThis.embed(report), preview.report);
  return {
    page,
    messages: () => page.evaluate(() => globalThis.messages),
    async close() {
      await page.close();
      server.close();
    },
  };
}

/** Runs every page at once, each with listeners of its own. */
async function attempt(browser, host, pages, options) {
  const runs = await Promise.all(
    Object.entries(pages).map(async ([name, page]) => {
      const to = await listen();
      return { name, to, preview: await open(browser, host(page(to), options)) };
    }),
  );
  await wait(SETTLE);
  const results = {};
  for (const { name, to, preview } of runs) {
    const ran = (await preview.messages()).includes('ran');
    results[name] = { ran, ...to.received };
    await preview.close();
    to.close();
  }
  return results;
}

const silent = (pages) =>
  Object.fromEntries(Object.keys(pages).map((name) => [name, { ran: true, packets: 0, connections: 0 }]));

for (const engine of [chromium, webkit]) {
  describe(engine.name(), () => {
    let browser;
    before(async () => {
      browser = await engine.launch();
    });
    after(() => browser?.close());

    test('the listeners hear a page that may use the network', async () => {
      const heard = await attempt(browser, hosts.artifact, { ...peers, ...requests }, { network: true });
      for (const name of Object.keys(peers)) assert.ok(heard[name].packets > 0, name);
      assert.ok(heard['a request'].connections > 0);
    });

    for (const [name, pages] of Object.entries({ peers, frames, hints, requests })) {
      test(`an artifact without network sends nothing: ${name}`, async () => {
        assert.deepEqual(await attempt(browser, hosts.artifact, pages), silent(pages));
      });
    }

    for (const kind of ['report', 'chat']) {
      test(`a ${kind} preview sends nothing`, async () => {
        const pages = { ...peers, ...hints, 'a frame in the markup': frames['a frame in the markup'] };
        assert.deepEqual(await attempt(browser, hosts[kind], pages), silent(pages));
      });
    }

    test('an ordinary page still works without network', async () => {
      const html = `<html lang="en"><head><link rel="stylesheet" href="a.css"></head><body><p id="styled">x</p>
        <script>document.write('<table>'); for (const n of [1, 2]) document.write('<tr><td>' + n + '</td></tr>');
          document.write('</table>');</script>
        <my-tag></my-tag><script>
          customElements.define('my-tag', class extends HTMLElement {
            connectedCallback() { this.attachShadow({ mode: 'open' }).innerHTML = '<b>shadow</b>'; }
          });
          const list = document.createElement('ul'); list.innerHTML = '<li>a<li>b'; document.body.append(list);
          localStorage.setItem('n', localStorage.getItem('n') + '1');
          addEventListener('load', () => top.postMessage({
            lang: document.documentElement.lang,
            color: getComputedStyle(document.getElementById('styled')).color,
            cells: document.querySelectorAll('table td').length, items: list.children.length,
            shadow: document.querySelector('my-tag').shadowRoot.textContent,
          }, '*'));
        </script></body></html>`;
      const files = { 'a.css': `data:text/css;base64,${btoa('p { color: rgb(1, 2, 3) }')}` };
      const preview = await open(browser, hosts.artifact(html, { files, saved: { n: '4' } }));
      await wait(SETTLE);
      const messages = await preview.messages();
      await preview.close();
      const page = { lang: 'en', color: 'rgb(1, 2, 3)', cells: 2, items: 2, shadow: 'shadow' };
      assert.deepEqual(
        messages.find((message) => message.lang !== undefined),
        page,
      );
      assert.deepEqual(
        messages.find(({ type }) => type === 'mainframe-preview-data'),
        { type: 'mainframe-preview-data', data: { n: '41' } },
      );
    });

    test('a chat preview still reports its height', async () => {
      const preview = await open(browser, hosts.chat('<div style="height: 777px">x</div>'));
      await wait(SETTLE);
      const heights = (await preview.messages()).map(
        ({ type, height }) => type === 'mainframe-preview-height' && height,
      );
      await preview.close();
      assert.ok(
        heights.some((height) => height >= 777),
        String(heights),
      );
    });
  });
}
