import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { chromium, webkit } from '@playwright/test';
import { artifact } from './hosts.mjs';
import { serve } from './servers.mjs';

for (const engine of [chromium, webkit]) {
  describe(engine.name(), () => {
    let browser;
    before(async () => {
      browser = await engine.launch();
    });
    after(() => browser?.close());

    async function open(t, html, options) {
      const server = await serve(artifact(html, {}, { saved: { old: '1' }, ...options }));
      const page = await browser.newPage();
      t.after(async () => {
        await page.close();
        server.close();
      });
      page.setDefaultTimeout(5000);
      await page.goto(server.url);
      await page.evaluate(() => {
        addEventListener('message', (event) => {
          if (event.data?.type !== 'mainframe-preview-ready') return;
          window.ready = true;
          event.stopImmediatePropagation();
        }, true);
        return window.embed();
      });
      await page.waitForFunction(() => window.ready);
      return page;
    }

    test('property writes and deletes share the storage methods and send just the changes', async (t) => {
      const page = await open(
        t,
        `<script>
        localStorage.name = 42;
        delete localStorage.old;
        top.postMessage([localStorage.getItem('name'), Object.keys(localStorage)], '*');
      </script>`,
      );
      await page.waitForFunction(() => messages.length > 0);
      assert.deepEqual(await page.evaluate(() => messages[0]), ['42', ['name']]);
      await page.waitForFunction(() => messages.length === 2);
      assert.deepEqual(await page.evaluate(() => messages[1].data), { name: '42', old: null });
    });

    test('a reload sees the preceding write before the next page script runs', async (t) => {
      const page = await open(
        t,
        `<button>Reload</button><script>
        if (localStorage.getItem('n')) localStorage.setItem('m', localStorage.getItem('n'));
        else localStorage.setItem('n', '1');
        document.querySelector('button').onclick = () => location.reload();
      </script>`,
      );
      await page.frameLocator('iframe').frameLocator('iframe').locator('button').click();
      await page.waitForFunction(() => messages.length >= 2);
      assert.deepEqual(await page.evaluate(() => messages[1].data), { m: '1' });
    });

    for (const network of [false, true]) {
      test(`empty links stay and fragments work with network ${network}`, async (t) => {
        const page = await open(
          t,
          `<a href="">Menu</a><a href="#end">End</a><script>
          document.addEventListener('click', event => {
            top.postMessage(event.defaultPrevented, '*');
            event.preventDefault();
          });
          document.querySelectorAll('a').forEach(link => link.click());
        </script>`,
          { network },
        );
        await page.waitForFunction(() => messages.length === 2);
        assert.deepEqual(await page.evaluate(() => messages), [true, false]);
      });
    }

    test('attached local downloads reach handlers but remote downloads stay blocked', async (t) => {
      const page = await open(
        t,
        `<a download href="data:text/plain,ok"></a><a download></a>
        <a download href="https://example.invalid"></a><script>
          const shadow = document.body.appendChild(document.createElement('a'));
          shadow.setAttributeNS('urn:test', 'href', '#local');
          shadow.setAttributeNS(null, 'href', 'https://example.invalid');
          document.querySelectorAll('a')[1].href = URL.createObjectURL(new Blob(['ok']));
          document.addEventListener('click', event => {
            top.postMessage(event.defaultPrevented, '*');
            event.preventDefault();
          });
          document.querySelectorAll('a').forEach(link => link.click());
        </script>`,
        { downloads: true },
      );
      await page.waitForFunction(() => messages.length === 4);
      assert.deepEqual(await page.evaluate(() => messages), [false, false, true, true]);
    });

    test('a router can handle relative links before the preview cancels navigation', async (t) => {
      const page = await open(
        t,
        `<a href="/notes">Notes</a><a href="notes">Notes</a><a href="./n">N</a><a href="?tab=2">Tab</a><script>
        document.addEventListener('click', event => {
          if (!event.defaultPrevented) event.target.textContent = 'Opened';
          top.postMessage(event.target.textContent, '*');
        });
        document.querySelectorAll('a').forEach(link => link.click());
      </script>`,
      );
      await page.waitForFunction(() => messages.length === 4);
      assert.deepEqual(await page.evaluate(() => messages), Array(4).fill('Opened'));
    });

    test('cancelling close reopens the host with its last entries', async (t) => {
      const page = await open(
        t,
        `<script>
        addEventListener('pagehide', () => localStorage.last = 'notes');
        top.postMessage(localStorage.last ?? 'ready', '*');
      </script>`,
      );
      await page.waitForFunction(() => messages.includes('ready'));
      await page.evaluate(() =>
        document.querySelector('iframe').contentWindow.postMessage('mainframe-preview-close', '*'),
      );
      await page.waitForFunction(() => messages.some((m) => m.type === 'mainframe-preview-closed'));
      await page.evaluate(() =>
        document.querySelector('iframe').contentWindow.postMessage('mainframe-preview-resume', '*'),
      );
      await page.waitForFunction(() => messages.includes('notes'));
    });

    test('the last pagehide write arrives before the host acknowledges close', async (t) => {
      const page = await open(
        t,
        `<script>
        addEventListener('pagehide', () => localStorage.setItem('last', 'notes'));
        top.postMessage('ready', '*');
      </script>`,
      );
      await page.waitForFunction(() => messages.includes('ready'));
      await page.evaluate(() =>
        document.querySelector('iframe').contentWindow.postMessage('mainframe-preview-close', '*'),
      );
      await page.waitForFunction(() => messages.length >= 2, null, { timeout: 2000 });
      assert.deepEqual(await page.evaluate(() => messages[1].data), { last: 'notes' });
      await page.waitForFunction(() => messages.length === 3);
      assert.equal(await page.evaluate(() => messages[2].type), 'mainframe-preview-closed');
    });
  });
}
