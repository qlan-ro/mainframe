import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from '../../packages/ui/node_modules/jsdom/lib/api.js';
import { CAPTURE_TIME, installCaptureRandom } from '../canvas/capture/determinism.mts';
import { LIVE_TASKS } from '../canvas/capture/areas/groups/session-panel-fixtures.mts';
import { serialise } from '../canvas/capture/serialise.mts';

async function renderFixture() {
  const { window } = new JSDOM('<main><button>Atlas</button></main>', { runScripts: 'outside-only' });
  try {
    window.eval('(' + installCaptureRandom.toString() + ')(41)');
    const button = window.document.querySelector('button');
    button.setAttribute('title', window.crypto.randomUUID());
    const task = LIVE_TASKS()[0];
    button.textContent = task.description + ' ' + (CAPTURE_TIME - task.startedAt) / 60_000;
    return await window.eval('(' + serialise.toString() + ')({aliases: []})');
  } finally {
    window.close();
  }
}

test('two fixture renders serialize to identical captures', async () => {
  const first = await renderFixture();
  assert.match(first.html, /Review the quota reset diff 4\.5/);
  assert.equal(JSON.stringify(await renderFixture()), JSON.stringify(first));
});

test('serialisation preserves the live select value', async () => {
  const { window } = new JSDOM('<select><option selected>First</option><option>Second</option></select>', {
    runScripts: 'outside-only',
  });
  try {
    window.document.querySelector('select').value = 'Second';
    const { html } = await window.eval('(' + serialise.toString() + ')({aliases: []})');
    const capture = new JSDOM(html);
    try {
      assert.equal(capture.window.document.querySelector('select').value, 'Second');
    } finally {
      capture.window.close();
    }
  } finally {
    window.close();
  }
});

test('interactive captures bind navigation only to the cloned controls', async () => {
  const { window } = new JSDOM('<button data-testid="files">Files</button>', { runScripts: 'outside-only' });
  try {
    const capture = window.eval('(' + serialise.toString() + ')');
    const { html } = await capture({ aliases: [], links: { '[data-testid=files]': 'tree' } });
    assert.match(html, /data-dcb-link="tree"/);
    assert.doesNotMatch(html, /data-testid/);
    assert.equal(window.document.querySelector('[data-dcb-link]'), null);
  } finally {
    window.close();
  }
});
