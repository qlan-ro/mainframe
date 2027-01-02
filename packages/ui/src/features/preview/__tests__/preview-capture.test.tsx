import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { get, mocks, native, renderPreview, setStatus, SCOPE } from './preview-fixture';

import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { PreviewInstance } from '../PreviewInstance';

let view: ReturnType<typeof renderPreview>;
const PNG = 'data:image/png;base64,iVBORw==';
const picker = () => screen.getByRole('button', { name: 'Comment' });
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
  useDraftContent.setState({ byThread: {} });
  await setStatus('running');
  view = renderPreview();
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => void vi.useRealTimers());

const note = () => screen.findByTestId('picked-note-input');
const write = async (text: string) => fireEvent.change(await note(), { target: { value: text } });
const addNote = () => act(async () => void fireEvent.click(screen.getByTestId('picked-note-save')));

it('takes one pick each time picking is armed, however many the page reports', async () => {
  fireEvent.click(picker());
  const flood = async () => {
    for (let i = 0; i < 20; i++) await act(async () => element());
  };
  await flood();
  expect(native.handle.capture).not.toHaveBeenCalled();
  fireEvent.click(picker());
  fireEvent.click(picker());
  pointAtPage();
  await flood();
  // The part that was picked, and the page to show behind the box.
  expect(native.handle.capture).toHaveBeenCalledTimes(2);
  await note();
  expect(picker()).toHaveAttribute('aria-pressed', 'true');
});

it('asks for a note beside each pick, over a still of the page, until Escape', async () => {
  // jsdom has no layout, and the native view hides only behind something with a size.
  const layout = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
  onTestFinished(() => layout.mockRestore());
  fireEvent.click(picker());
  pointAtPage();
  await act(async () => element());
  expect(native.handle.capture).toHaveBeenCalledWith({ x: 0, y: 0, w: 800, h: 600 });
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Note on .btn');
  expect(document.querySelector('[data-page-cover] img')).toHaveAttribute('src', PNG);
  await waitFor(() => expect(native.handle.setVisible).toHaveBeenLastCalledWith(false));
  await write('Show when it resets');
  await addNote();
  expect(mocks.addToDraft).toHaveBeenLastCalledWith(
    [{ kind: 'capture', type: 'element', selector: '.btn', imageDataUrl: PNG, note: 'Show when it resets' }],
    true,
  );
  expect(screen.queryByRole('dialog')).toBeNull();

  pointAtPage();
  await act(async () => native.page.regionPicked({ tabId: 't1', region: { x: 1, y: 2, w: 30, h: 40 } }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Region 30 × 40');
  await addNote();
  expect(mocks.addToDraft).toHaveBeenLastCalledWith(
    [{ kind: 'capture', type: 'screenshot', region: { w: 30, h: 40 }, imageDataUrl: PNG, note: '' }],
    true,
  );
  expect(picker()).toHaveAttribute('aria-pressed', 'true');

  await act(async () => void fireEvent.keyDown(picker(), { key: 'Enter' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Whole page');
  fireEvent.keyDown(await note(), { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(mocks.addToDraft).toHaveBeenCalledTimes(2);

  fireEvent.keyDown(picker(), { key: 'Escape' });
  expect(picker()).toHaveAttribute('aria-pressed', 'false');
  pointAtPage();
  await act(async () => element());
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('keeps a note that is being written when the view changes', async () => {
  fireEvent.click(picker());
  pointAtPage();
  await act(async () => element());
  await write('Half a note');
  for (let i = 0; i < 2; i++) {
    await act(async () => void fireEvent.click(get('device-mobile')));
    expect(await note()).toHaveValue('Half a note');
  }
  expect(draftItemsOf('chat-1')).toEqual([]);
  expect(native.handle.destroy).not.toHaveBeenCalled();
});

it.each(['closing the tab', 'switching sessions', 'a second press on the button'])(
  'puts words that were not added into their own message on %s',
  async (action) => {
    fireEvent.click(picker());
    pointAtPage();
    await act(async () => element());
    await write('Show when it resets');
    if (action === 'closing the tab') view.unmount();
    else if (action === 'switching sessions') {
      mocks.place = { chatId: 'chat-2' };
      view.rerender(<PreviewInstance tabId="t1" config="web" visible scopeKey={SCOPE} port={3000} projectId="proj" />);
      expect(screen.queryByRole('dialog')).toBeNull();
    } else fireEvent.click(picker());
    expect(draftItemsOf('chat-1')).toMatchObject([{ selector: '.btn', note: 'Show when it resets' }]);
    expect(draftItemsOf('chat-2')).toEqual([]);
  },
);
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
  if (action === 'a crash') await setStatus('failed');
  else if (action === 'closing the tab') view.unmount();
  else {
    mocks.place = { chatId: 'chat-2' };
    view.rerender(<PreviewInstance tabId="t1" config="web" visible scopeKey={SCOPE} port={3000} projectId="proj" />);
    expect(picker()).toHaveAttribute('aria-pressed', 'false');
  }
  await act(async () => resolve(new Uint8Array()));
  expect(screen.queryByRole('dialog')).toBeNull();
  if (action !== 'a crash') return;
  expect(get('body-failed')).toHaveTextContent('web stopped with an error');
  expect(screen.getByTestId('run-console-drawer-toggle')).toHaveAttribute('aria-expanded', 'true');
});
