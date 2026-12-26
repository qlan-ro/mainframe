/** The webview address bar the preview and URL tabs share. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { PreviewUrlBar } from '../PreviewUrlBar';
import { fakePreviewHandle } from './fake-preview-handle';

const SEED = 'http://localhost:3000';
const get = (name: string) => screen.getByTestId(`preview-url-${name}`);
const bar = (props: Partial<Parameters<typeof PreviewUrlBar>[0]>) => (
  <PreviewUrlBar handle={null} seedUrl={SEED} enabled {...props} />
);
const renderBar = (props: Parameters<typeof bar>[0]) => render(bar(props), { wrapper: TooltipProvider });
const enter = (value: string) => {
  fireEvent.change(get('input'), { target: { value } });
  fireEvent.keyDown(get('input'), { key: 'Enter' });
};

it.each([
  ['localhost:3000/dashboard', 'http://localhost:3000/dashboard'],
  ['https://example.com/docs', 'https://example.com/docs'],
  ['  localhost:4000  ', 'http://localhost:4000/'],
])('loads "%s" as %s, or hands it to an owner that commits it', (typed, url) => {
  const { handle } = fakePreviewHandle();
  const onCommitUrl = vi.fn();
  const { rerender } = renderBar({ handle });
  enter(typed);
  expect(handle.navigate).toHaveBeenCalledExactlyOnceWith(url);
  expect(get('input')).toHaveValue(url);

  rerender(bar({ handle, onCommitUrl }));
  enter(typed);
  expect(onCommitUrl).toHaveBeenCalledExactlyOnceWith(url);
  expect(handle.navigate).toHaveBeenCalledTimes(1);
});

it.each(['   ', 'http://', '::::', 'javascript://x', 'data:text/html,x', 'file:///etc/passwd'])(
  'refuses "%s", marked invalid until Escape restores the address',
  (typed) => {
    const { handle } = fakePreviewHandle();
    const onCommitUrl = vi.fn();
    const { rerender } = renderBar({ handle });
    for (const owner of [undefined, onCommitUrl]) {
      rerender(bar({ handle, onCommitUrl: owner }));
      enter(typed);
      expect(get('input')).toHaveAttribute('aria-invalid', 'true');
      fireEvent.keyDown(get('input'), { key: 'Escape' });
      expect(get('input')).toHaveAttribute('aria-invalid', 'false');
      expect(get('input')).toHaveValue(SEED);
    }
    expect(handle.navigate).not.toHaveBeenCalled();
    expect(onCommitUrl).not.toHaveBeenCalled();
  },
);

it('follows the webview through its history and reloads the page it is on', () => {
  const { handle, page } = fakePreviewHandle();
  renderBar({ handle });
  fireEvent.click(get('back'));
  fireEvent.click(get('forward'));
  expect(handle.goHistory.mock.calls).toEqual([[-1], [1]]);
  fireEvent.contextMenu(get('reload'));
  fireEvent.click(get('clear-cache'));
  expect(handle.clearCache).toHaveBeenCalledTimes(1);
  expect(handle.navigate).not.toHaveBeenCalled();

  act(() => page.navigated(`${SEED}/deep/page`));
  expect(get('input')).toHaveValue(`${SEED}/deep/page`);
  fireEvent.click(get('reload'));
  expect(handle.navigate).toHaveBeenCalledExactlyOnceWith(`${SEED}/deep/page`);
  fireEvent.contextMenu(get('reload'));
  fireEvent.click(get('reload-item'));
  expect(handle.navigate).toHaveBeenCalledTimes(2);
});

it('shows a new seed, and keeps the last one when its seed goes away', () => {
  const { rerender } = renderBar({});
  rerender(bar({ seedUrl: 'https://example.com/docs' }));
  expect(get('input')).toHaveValue('https://example.com/docs');
  rerender(bar({ seedUrl: null }));
  expect(get('input')).toHaveValue('https://example.com/docs');
});

it('accepts typing without a webview to act on, unless it is disabled', () => {
  const { rerender } = renderBar({});
  expect(get('input')).toBeEnabled();
  for (const action of ['back', 'forward']) expect(get(action)).toBeDisabled();
  for (const action of ['reload', 'open-browser']) expect(get(action)).toHaveAttribute('aria-disabled', 'true');
  rerender(bar({ enabled: false }));
  expect(get('input')).toBeDisabled();
});
