import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, webkit } from '@playwright/test';
import { building } from './building.mjs';
import { artifact, hosts } from './hosts.mjs';
import { moving, online, ordinary, peers, rewriting } from './pages.mjs';
import { listen, serve } from './servers.mjs';

/** Long enough for a peer connection to repeat its first request. */
const SETTLE = 2500;
/** What an engine doesn't have or doesn't do, so an open page can't show it either. */
const ABSENT = { chromium: ['a script address', 'XSLTProcessor'], webkit: ['define', 'stream methods'] };
/** A page without the preview's policy and guard. */
const open = (html) => ({ html });
/** An artifact's page that its person let use the network. */
const allowed = (html) => artifact(html, {}, { network: true });

async function show(browser, preview) {
  const server = await serve(preview);
  const page = await browser.newPage();
  await page.addInitScript(() => {
    globalThis.nativeCreate = document.createElement.bind(document);
  });
  await page.goto(server.url);
  await page.evaluate((report) => globalThis.embed(report), preview.report);
  return {
    messages: () => page.evaluate(() => globalThis.messages),
    link: () => (preview.policy ? page.frameLocator('iframe') : page).frameLocator('iframe').locator('a'),
    source: () => page.frameLocator('iframe').locator('iframe').getAttribute('srcdoc'),
    picture: () => page.screenshot(),
    async close() {
      await page.close();
      server.close();
    },
  };
}

/** The messages a page sent while it settled. */
async function said(browser, preview) {
  const shown = await show(browser, preview);
  await wait(SETTLE);
  const messages = await shown.messages();
  await shown.close();
  return messages;
}

/** How a page looks in the chat once it has reported its height. */
async function drawn(browser, html) {
  const shown = await show(browser, hosts.chat(html));
  await wait(500);
  const picture = await shown.picture();
  await shown.close();
  return picture;
}

/** Opens every online page at once, each with listeners of its own. */
async function heard(browser, host) {
  const runs = await Promise.all(
    Object.entries(online).map(async ([name, page]) => {
      const to = await listen();
      return { name, to, preview: await show(browser, host(page(to))) };
    }),
  );
  await wait(SETTLE);
  const results = {};
  for (const { name, to, preview } of runs) {
    results[name] = { ran: (await preview.messages()).includes('ran'), ...to.received };
    await preview.close();
    to.close();
  }
  return results;
}

/** The connections that a click with `button` on a link makes. */
async function clicked(browser, host, button) {
  const to = await listen();
  const shown = await show(browser, host(`<a href="${to.url}">Elsewhere</a>`));
  await shown.link().click({ button });
  await wait(SETTLE);
  await shown.close();
  to.close();
  return to.received.connections;
}

async function hasPeers(browser) {
  const page = await browser.newPage();
  const found = await page.evaluate(() => typeof RTCPeerConnection === 'function');
  await page.close();
  return found;
}

for (const engine of [chromium, webkit]) {
  describe(engine.name(), () => {
    let browser;
    const absent = (name) => ABSENT[engine.name()].includes(name) && `not in ${engine.name()}`;
    before(async () => {
      browser = await engine.launch();
    });
    after(() => browser?.close());

    test('the listeners hear a page that has the network', async (t) => {
      const results = await heard(browser, open);
      const noPeers = !(await hasPeers(browser)) && 'this browser build has no RTCPeerConnection';
      for (const [name, { packets, connections }] of Object.entries(results)) {
        const count = packets + connections;
        // Only some engines connect ahead for a link.
        const ahead = /^a link/.test(name) && count === 0 && 'this browser does not connect ahead for links';
        const skip = absent(name) || (peers.includes(name) && noPeers) || ahead;
        await t.test(name, { skip }, () => assert.ok(count > 0));
      }
    });

    test('a click on a link in an open page connects', async (t) => {
      for (const button of ['left', 'middle']) {
        const count = await clicked(browser, open, button);
        const skip = count === 0 && 'this browser does not connect for it';
        await t.test(button, { skip }, () => assert.ok(count > 0));
      }
    });

    test('every way to build markup makes closed elements in an open page', async (t) => {
      const { made } = (await said(browser, open(building))).find((message) => message.made);
      for (const [name, count] of Object.entries(made)) {
        await t.test(name, { skip: absent(name) }, () => assert.ok(count > 0));
      }
    });

    test('an artifact that may use the network reaches it and follows its own links', async () => {
      const results = await heard(browser, allowed);
      assert.ok(results['a request'].connections > 0);
      const page = `<style>p { margin-top: 3000px }</style><a href="#end">End</a><p id="end">end</p>
        <script>document.querySelector('a').click();
          setTimeout(() => top.postMessage({ hash: location.hash, down: scrollY > 1000 }, '*'), 60);</script>`;
      assert.deepEqual(await said(browser, allowed(page)), [{ hash: '#end', down: true }]);
    });

    test('an artifact keeps what its page saves', async () => {
      const page = "<script>localStorage.setItem('n', localStorage.getItem('n') + '1');</script>";
      const messages = await said(browser, artifact(page, {}, { saved: { n: '4' } }));
      const saved = messages.find(({ type }) => type === 'mainframe-preview-data');
      assert.deepEqual(saved, { type: 'mainframe-preview-data', data: { n: '41' } });
    });

    test('a dark page fills its frame in the chat', async () => {
      const filled = await drawn(browser, '<style>html{background:#111}</style>');
      const body = await drawn(browser, '<style>body{background:#111}</style>');
      assert.ok(body.equals(filled));
      assert.ok(!body.equals(await drawn(browser, '')));
    });

    for (const [kind, host] of Object.entries(hosts)) {
      test(`the ${kind} preview stays offline`, async () => {
        const silent = { ran: true, packets: 0, connections: 0 };
        const expected = Object.fromEntries(Object.keys(online).map((name) => [name, silent]));
        assert.deepEqual(await heard(browser, host), expected);
      });

      test(`a click on a link in the ${kind} preview stays offline`, async () => {
        for (const button of ['left', 'middle']) assert.equal(await clicked(browser, host, button), 0, button);
      });

      test(`the ${kind} preview resolves no names ahead`, async () => {
        const shown = await show(browser, host('<p>x</p>'));
        const source = await shown.source();
        await shown.close();
        assert.match(source, /^<!doctype html><meta http-equiv="x-dns-prefetch-control" content="off">/);
      });

      test(`the ${kind} preview has no closed elements, however its page builds markup`, async () => {
        const { made } = (await said(browser, host(building))).find((message) => message.made);
        assert.deepEqual(made, Object.fromEntries(Object.keys(made).map((name) => [name, 0])));
      });

      test(`the ${kind} preview stays open while its page moves within itself`, async () => {
        const result = (await said(browser, host(moving))).find((message) => message.places);
        const end = '#end in view';
        assert.deepEqual(result, {
          opened: true,
          places: {
            link: end,
            stopped: end,
            drawn: end,
            area: end,
            shadow: end,
            href: end,
            replace: end,
            push: '#end step 1',
            query: ' step 2',
            top: '',
            outside: '',
          },
        });
      });

      test(`a page in the ${kind} preview can write itself again`, async () => {
        const messages = await said(browser, host(rewriting));
        assert.equal(messages.filter((message) => message === 'ran').length, 2);
      });

      test(`an ordinary page works in the ${kind} preview`, async () => {
        const messages = await said(browser, host(ordinary, { 'a.css': 'p { color: rgb(1, 2, 3) }' }));
        const { color, ...page } = messages.find(({ lang }) => lang !== undefined);
        const log = ['written', 'svg', 'created', 'handler', 'sent Ana'];
        assert.deepEqual(page, {
          log,
          lang: 'en',
          items: 2,
          cells: 2,
          less: '1 <2',
          pixel: [9, 8, 7, 255],
          border: '3px',
          checked: true,
          copy: 'copy',
          shadow: 'shadow',
        });
        if (kind === 'chat')
          assert.ok(messages.some(({ type, height }) => type === 'mainframe-preview-height' && height >= 777));
        else assert.equal(color, 'rgb(1, 2, 3)');
      });
    }
  });
}
