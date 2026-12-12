/** Capturing a running preview into the message being written: whole page, region or element. */
import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { useSandboxStore } from '@/store/sandbox';
import { fakePreviewHandle } from './fake-preview-handle';
import { get, mocks, native, query, renderPreview, sandbox, setStatus } from './preview-fixture';

const PNG = 'data:image/png;base64,iVBORw==';
const click = (name: string) => fireEvent.click(get(name));
const isPressed = (name: string) => get(`toolbar-${name}`).getAttribute('aria-pressed') === 'true';
const notes = () => screen.queryAllByTestId(/^preview-annotation-input-/);
const capturePage = () => act(async () => click('toolbar-capture'));
const pickElement = (rect: object, selector: string | null = '.btn', viewport = { x: 0, y: 0, w: 800, h: 600 }) =>
  act(async () => native.page.inspected({ tabId: 't1', selector, rect, viewport } as never));
const pickRegion = (region: { x: number; y: number; w: number; h: number } | null) =>
  act(async () => native.page.regionPicked({ tabId: 't1', region }));

beforeEach(async () => {
  await setStatus('running');
});

it('shows a page capture to annotate over a still of the hidden webview, until it is cancelled', async () => {
  renderPreview();
  expect(native.handle.setVisible).toHaveBeenLastCalledWith(true);
  await capturePage();
  expect(native.handle.capture.mock.calls).toEqual([[], []]);
  expect(sandbox().captures).toEqual([{ id: expect.any(String), type: 'screenshot', imageDataUrl: PNG }]);
  expect(get('annotation-backdrop')).toHaveAttribute('src', PNG);
  expect(native.handle.setVisible).toHaveBeenLastCalledWith(false);

  click('annotation-cancel');
  expect(query('annotation-popover')).not.toBeInTheDocument();
  expect(query('annotation-backdrop')).not.toBeInTheDocument();
  expect(sandbox().captures).toEqual([]);
  expect(native.handle.setVisible).toHaveBeenLastCalledWith(true);
});

it('needs no still for a webview that stacks inside the page', async () => {
  Object.assign(native, fakePreviewHandle(false));
  renderPreview();
  await capturePage();
  expect(get('annotation-popover')).toBeInTheDocument();
  expect(native.handle.capture).toHaveBeenCalledTimes(1);
  expect(query('annotation-backdrop')).not.toBeInTheDocument();
});

it('adds an element and a region to the message with their notes, and keeps them while there is none', async () => {
  renderPreview();
  click('toolbar-inspect');
  await pickElement({ x: 100, y: 100, w: 200, h: 50 });
  expect(native.handle.capture).toHaveBeenNthCalledWith(1, { x: 80, y: 80, w: 240, h: 90 });
  click('toolbar-region');
  await pickRegion({ x: 10, y: 20, w: 30, h: 40 });
  expect(native.handle.capture).toHaveBeenNthCalledWith(3, { x: 10, y: 20, w: 30, h: 40 });
  expect(notes()).toHaveLength(2);
  expect(get('annotation-list')).toHaveTextContent('.btn');
  fireEvent.change(notes()[0]!, { target: { value: 'old' } });
  fireEvent.change(notes()[0]!, { target: { value: 'new note' } });

  mocks.addToDraft.mockReturnValueOnce(false);
  expect(get('annotation-submit')).toHaveTextContent('Add to message');
  click('annotation-submit');
  expect(get('annotation-popover')).toBeInTheDocument();
  expect(sandbox().captures).toHaveLength(2);

  click('annotation-submit');
  expect(mocks.addToDraft).toHaveBeenLastCalledWith([
    { kind: 'capture', type: 'element', imageDataUrl: PNG, selector: '.btn', note: 'new note' },
    { kind: 'capture', type: 'screenshot', imageDataUrl: PNG, region: { w: 30, h: 40 }, note: '' },
  ]);
  expect(sandbox().captures).toEqual([]);
  expect(query('annotation-popover')).not.toBeInTheDocument();
  expect(query('annotation-backdrop')).not.toBeInTheDocument();
});

it('closes when a project switch takes the captures, which keep their notes', async () => {
  renderPreview();
  await capturePage();
  fireEvent.change(notes()[0]!, { target: { value: 'half a note' } });
  const taken = sandbox().captures;
  act(() => useSandboxStore.setState({ captures: [] }));
  expect(query('annotation-popover')).not.toBeInTheDocument();
  expect(query('annotation-backdrop')).not.toBeInTheDocument();
  expect(native.handle.setVisible).toHaveBeenLastCalledWith(true);
  expect(taken).toEqual([expect.objectContaining({ annotation: 'half a note' })]);
});

it('keeps an element capture inside the page', async () => {
  renderPreview();
  await pickElement({ x: 5, y: 5, w: 790, h: 590 });
  expect(native.handle.capture).toHaveBeenNthCalledWith(1, { x: 0, y: 0, w: 800, h: 600 });
});

it('arms one picker at a time, and disarms it on a second click, a pick or an escape', async () => {
  const { handle } = native;
  renderPreview();
  click('toolbar-inspect');
  expect([isPressed('inspect'), isPressed('region')]).toEqual([true, false]);
  expect(handle.startInspect).toHaveBeenCalledTimes(1);

  click('toolbar-region');
  expect([isPressed('inspect'), isPressed('region')]).toEqual([false, true]);
  expect(handle.cancelInspect).toHaveBeenCalledTimes(1);
  expect(handle.startRegionSelect).toHaveBeenCalledTimes(1);
  await pickRegion(null);
  expect(isPressed('region')).toBe(false);

  click('toolbar-inspect');
  click('toolbar-inspect');
  expect(isPressed('inspect')).toBe(false);
  expect(handle.cancelInspect).toHaveBeenCalledTimes(2);
  expect(handle.startInspect).toHaveBeenCalledTimes(2);

  click('toolbar-inspect');
  await pickElement({}, null);
  expect(isPressed('inspect')).toBe(false);
  expect(handle.capture).not.toHaveBeenCalled();

  click('toolbar-inspect');
  await pickElement({ x: 48, y: 48, w: 416, h: 110 });
  expect(isPressed('inspect')).toBe(false);
  click('toolbar-region');
  await pickRegion({ x: 1, y: 2, w: 3, h: 4 });
  expect(isPressed('region')).toBe(false);
  expect(notes()).toHaveLength(2);
});
