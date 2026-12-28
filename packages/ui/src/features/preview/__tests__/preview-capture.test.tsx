import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { get, mocks, native, renderPreview, setStatus, SCOPE } from './preview-fixture';

import { PreviewInstance } from '../PreviewInstance';

let view: ReturnType<typeof renderPreview>;
const PNG = 'data:image/png;base64,iVBORw==';
const picker = () => get('toolbar-inspect');
const pointAtPage = () => vi.setSystemTime(Date.now() + 1000);
/** What the page reports, whether a person picked it or a script made it up. */
const element = () =>
  native.page.inspected({
    tabId: 't1',
    selector: '.btn',
    rect: { x: 5, y: 5, w: 790, h: 590 },
    viewport: { w: 800, h: 600 },
  } as never);

beforeEach(async () => {
  await setStatus('running');
  view = renderPreview();
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => void vi.useRealTimers());

it('takes one pick each time picking is armed, however many the page reports', async () => {
  fireEvent.click(picker());
  const flood = async () => {
    for (let i = 0; i < 20; i++) await act(async () => element());
  };
  await flood();
  expect(mocks.addToDraft).not.toHaveBeenCalled();
  fireEvent.click(picker());
  fireEvent.click(picker());
  pointAtPage();
  await flood();
  expect(mocks.addToDraft).toHaveBeenCalledTimes(1);
  expect(picker()).toHaveAttribute('aria-pressed', 'true');
});
it('adds successive picks directly to the draft until Escape', async () => {
  fireEvent.click(picker());
  // The native page view covers the body, so a hint in there is never seen.
  expect(get('body-running')).not.toContainElement(get('inspect-active-indicator'));
  pointAtPage();
  await act(async () => element());
  expect(native.handle.capture).toHaveBeenCalledWith({ x: 0, y: 0, w: 800, h: 600 });
  expect(mocks.addToDraft).toHaveBeenCalledWith([
    { kind: 'capture', type: 'element', selector: '.btn', imageDataUrl: PNG, note: '' },
  ]);
  pointAtPage();
  await act(async () => native.page.regionPicked({ tabId: 't1', region: { x: 1, y: 2, w: 30, h: 40 } }));
  expect(mocks.addToDraft).toHaveBeenCalledWith([
    { kind: 'capture', type: 'screenshot', region: { w: 30, h: 40 }, imageDataUrl: PNG, note: '' },
  ]);
  expect(picker()).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByTestId('preview-annotation-popover')).toBeNull();
  await act(async () => void fireEvent.keyDown(picker(), { key: 'Enter' }));
  expect(mocks.addToDraft).toHaveBeenCalledTimes(3);
  fireEvent.keyDown(picker(), { key: 'Escape' });
  expect(picker()).toHaveAttribute('aria-pressed', 'false');
  pointAtPage();
  await act(async () => element());
  expect(mocks.addToDraft).toHaveBeenCalledTimes(3);
});
it.each(['a crash', 'closing the tab', 'switching sessions'])('drops late captures after %s', async (action) => {
  let resolve!: (data: Uint8Array<ArrayBuffer>) => void;
  native.handle.capture.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  fireEvent.click(picker());
  pointAtPage();
  element();
  const previous = mocks.addToDraft;
  if (action === 'a crash') await setStatus('failed');
  else if (action === 'closing the tab') view.unmount();
  else {
    mocks.place = { chatId: 'chat-2' };
    mocks.addToDraft = vi.fn().mockReturnValue(true);
    view.rerender(<PreviewInstance tabId="t1" config="web" visible scopeKey={SCOPE} port={3000} projectId="proj" />);
    expect(picker()).toHaveAttribute('aria-pressed', 'false');
  }
  await act(async () => resolve(new Uint8Array()));
  expect(mocks.addToDraft).not.toHaveBeenCalled();
  expect(previous).not.toHaveBeenCalled();
  if (action !== 'a crash') return;
  expect(get('body-failed')).toHaveTextContent('web stopped with an error');
  expect(screen.getByTestId('run-console-drawer-toggle')).toHaveAttribute('aria-expanded', 'true');
});
