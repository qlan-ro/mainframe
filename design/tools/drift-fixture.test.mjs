import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from '../../packages/ui/node_modules/jsdom/lib/api.js';
import { CAPTURE_TIME, installCaptureRandom } from '../canvas/capture/determinism.mts';
import { serialise } from '../canvas/capture/serialise.mts';

async function renderFixture() {
  const { window } = new JSDOM('<main><button>Atlas</button></main>', { runScripts: 'outside-only' });
  try {
    window.Date.now = () => CAPTURE_TIME;
    window.eval('(' + installCaptureRandom.toString() + ')(41)');
    const button = window.document.querySelector('button');
    button.setAttribute('title', window.crypto.randomUUID());
    button.textContent += ' ' + new window.Date(window.Date.now()).toISOString();
    return await window.eval('(' + serialise.toString() + ')([])');
  } finally {
    window.close();
  }
}

test('two fixture renders serialize to identical captures', async () => {
  const first = await renderFixture();
  assert.match(first.html, /Atlas 2026-11-25T12:00:00/);
  assert.equal(JSON.stringify(await renderFixture()), JSON.stringify(first));
});
