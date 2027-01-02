// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import * as native from '../tauri/preview';
import { mountTauriPreview } from '../tauri-preview';

vi.mock('../tauri/preview');

const URL = 'http://localhost:3000';

beforeEach(() => {
  for (const command of Object.values(native))
    vi.mocked(command)
      .mockReset()
      .mockResolvedValue(undefined as never);
});

/** A macrotask, so every op already queued on the handle has run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function anchor(left: number, top: number, width: number, height: number): HTMLElement {
  const element = document.createElement('div');
  element.getBoundingClientRect = () => ({ left, top, width, height }) as DOMRect;
  document.body.appendChild(element);
  return element;
}

function mountPreview() {
  const element = anchor(10, 20, 300, 400);
  const handle = mountTauriPreview(element, URL);
  return { handle, element, tabId: vi.mocked(native.previewCreate).mock.calls[0]![0] };
}

it('creates its tab at the container’s rect, then navigates, steps history and starts a pick there', async () => {
  const { handle, tabId } = mountPreview();
  expect(native.previewCreate).toHaveBeenCalledExactlyOnceWith(tabId, URL, { x: 10, y: 20, w: 300, h: 400 });

  await handle.navigate('http://localhost:4000');
  await handle.goHistory!(-1);
  await handle.goHistory!(1);
  await handle.startInspect();
  expect(native.previewNavigate).toHaveBeenCalledExactlyOnceWith(tabId, 'http://localhost:4000');
  expect(vi.mocked(native.previewEval).mock.calls).toEqual([
    [tabId, 'window.history.back()'],
    [tabId, 'window.history.forward()'],
    [tabId, expect.stringContaining(`__mfInspectInstall('${tabId}')`)],
  ]);
});

// An op that overtook the create would be lost, and the webview would stay over the app.
it('holds every op until the tab exists, and runs the later ones even when one fails', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  let created!: () => void;
  vi.mocked(native.previewCreate).mockReturnValue(new Promise((resolve) => (created = resolve)));
  vi.mocked(native.previewSetVisible).mockRejectedValueOnce(new Error('boom'));
  const { handle, tabId } = mountPreview();
  handle.setVisible(false);
  handle.destroy();
  await flush();
  expect(native.previewSetVisible).not.toHaveBeenCalled();
  expect(native.previewDestroy).not.toHaveBeenCalled();

  created();
  await flush();
  expect(native.previewSetVisible).toHaveBeenCalledExactlyOnceWith(tabId, false);
  expect(native.previewDestroy).toHaveBeenCalledExactlyOnceWith(tabId);
  warn.mockRestore();
});

it('keeps the native bounds on the anchor, and leaves them alone once it is detached', async () => {
  const { handle, tabId, element } = mountPreview();
  handle.refit();
  await flush();
  element.getBoundingClientRect = () => new DOMRect(50, 60, 230, 420);
  handle.setDevice('mobile');
  await flush();
  const followed = [
    [tabId, { x: 10, y: 20, w: 300, h: 400 }],
    [tabId, { x: 50, y: 60, w: 230, h: 420 }],
  ];
  expect(vi.mocked(native.previewSetBounds).mock.calls).toEqual(followed);

  element.remove();
  handle.refit();
  await flush();
  expect(vi.mocked(native.previewSetBounds).mock.calls).toEqual(followed);
});

it.each([
  ['onRegionSelect', 'onRegionSelectResult', { region: { x: 1, y: 2, w: 3, h: 4 } }],
  ['onNavigate', 'onNavigateResult', { url: `${URL}/x` }],
] as const)('%s delivers every event of its own tab until unsubscribed', async (subscribe, source, payload) => {
  let emit!: (result: object) => void;
  const unlisten = vi.fn();
  vi.mocked(native[source]).mockImplementation(async (callback: (result: never) => void) => {
    emit = callback as typeof emit;
    return unlisten;
  });
  const { handle, tabId } = mountPreview();
  const received = vi.fn();
  const unsubscribe = handle[subscribe](received);
  await flush();

  emit({ tabId: 'preview-other', ...payload });
  expect(received).not.toHaveBeenCalled();
  emit({ tabId, ...payload });
  emit({ tabId, ...payload });
  const delivered = 'url' in payload ? payload.url : { tabId, ...payload };
  expect(received.mock.calls).toEqual([[delivered], [delivered]]);

  unsubscribe();
  expect(unlisten).toHaveBeenCalledTimes(1);
});
