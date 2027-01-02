/**
 * A web link (T1d, #341): where it opens, its context menu, tooltip and
 * keyboard; and a footnote, which jumps inside its own reply.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import { HostProvider } from '@/lib/host';
import { useUiPrefs } from '@/store/ui-prefs';
import { FakeHostBridge } from '@/lib/host/fake-adapter';

const f = vi.hoisted(() => ({ tab: vi.fn(), preparePreview: vi.fn() }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: f.tab }));
vi.mock('@/lib/api/artifacts', () => ({ prepareArtifactPreview: f.preparePreview }));

import { markdownComponents } from '../../parts/markdown-text';
import { WebLink } from '../WebLink';

const A = markdownComponents.a as React.ComponentType<React.AnchorHTMLAttributes<HTMLAnchorElement>>;

let fake: FakeHostBridge;
function show(content: React.ReactNode) {
  fake = new FakeHostBridge();
  vi.spyOn(fake.shell, 'openExternal').mockResolvedValue(undefined);
  render(
    <HostProvider host={fake}>
      <TooltipProvider delayDuration={0}>{content}</TooltipProvider>
    </HostProvider>,
  );
}
const link = () => screen.getByRole('link', { name: 'link text' });

beforeEach(() => {
  vi.clearAllMocks();
  useUiPrefs.setState({ openLinksIn: 'workspace' });
});

describe('where it opens', () => {
  const WEB = 'https://example.com';
  const ARTIFACT = 'https://claude.ai/artifact/V1LAdjrXoKC7jVLpHnV1D2';
  const PREVIEW = '/api/artifact-preview/V1/179/index';
  const click = () => fireEvent.click(link());
  const middle = () => {
    const event = new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true });
    fireEvent(link(), event);
    expect(event.defaultPrevented).toBe(true);
  };
  const pick = (row: string) => () => {
    fireEvent.contextMenu(link());
    fireEvent.click(screen.getByTestId(row));
  };
  it.each([
    ['a web page in the browser on middle click', WEB, 'workspace', middle, { external: WEB }],
    ['a web page in a workspace tab by default', WEB, 'workspace', click, { tab: WEB }],
    ['a web page in the browser when the setting says so', WEB, 'browser', click, { external: WEB }],
    ['a web page in a tab from the menu', WEB, 'browser', pick('chat-link-open-in-app'), { tab: WEB }],
    [
      'what the workspace cannot show through the system',
      'mailto:a@b.com',
      'workspace',
      click,
      { external: 'mailto:' },
    ],
    // The fake host has no webview, so the local preview opens as a browser tab.
    ['an artifact as its local preview', ARTIFACT, 'workspace', click, { external: PREVIEW, prepared: ARTIFACT }],
    ['an artifact on claude.ai from the menu', ARTIFACT, 'workspace', pick('chat-link-open'), { external: ARTIFACT }],
    ['an artifact on claude.ai by the setting', ARTIFACT, 'browser', click, { external: ARTIFACT }],
  ] as const)('opens %s', async (_name, href, openLinksIn, gesture, opened) => {
    useUiPrefs.setState({ openLinksIn });
    f.preparePreview.mockResolvedValue({ status: 'ready', path: PREVIEW, title: 'Coffee Pricing' });
    show(<A href={href}>link text</A>);
    gesture();
    const { tab, external, prepared } = { tab: undefined, external: undefined, prepared: undefined, ...opened };
    await waitFor(() =>
      expect(vi.mocked(fake.shell.openExternal).mock.calls).toEqual(
        external ? [[expect.stringContaining(external)]] : [],
      ),
    );
    expect(f.tab.mock.calls).toEqual(tab ? [[{ type: 'open-url-tab', url: tab }]] : []);
    expect(f.preparePreview.mock.calls).toEqual(prepared ? [[prepared]] : []);
  });

  it.each([
    [WEB, ['Open in Mainframe', 'Open in browser', 'Copy link']],
    ['mailto:a@b.com', ['Open in browser', 'Copy link']],
    ['/docs', ['Open in browser', 'Copy link']],
    ['README.md', ['Open in browser', 'Copy link']],
  ])('offers for %s: %j', (href, rows) => {
    show(<WebLink href={href}>link text</WebLink>);
    fireEvent.contextMenu(link());
    expect(screen.getAllByRole('menuitem').map((row) => row.textContent)).toEqual(rows);
  });

  it('logs only scheme and host when opening a link fails', async () => {
    useUiPrefs.setState({ openLinksIn: 'browser' });
    show(<A href="https://user:secret@example.com:8443/private?token=secret#private">link text</A>);
    vi.mocked(fake.shell.openExternal).mockRejectedValueOnce(new Error('private URL'));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    click();
    await waitFor(() =>
      expect(warning.mock.calls).toEqual([['[links] openExternal failed', 'https:', 'example.com:8443']]),
    );
    warning.mockRestore();
  });
});

it('lifts the transcript’s fade mask, which would cut its tooltip off, while that is open', async () => {
  const css = readFileSync('src/styles/globals.css', 'utf8');
  const unmask = /\n(\[data-mf-chat-thread\]:has\([^{]*) \{\s*mask-image: none;\s*\}/.exec(css)!;
  // Outside every `@layer`, so it wins over the mask's utility, which lies in one.
  const before = css.slice(0, unmask.index);
  expect(before.split('{').length).toBe(before.split('}').length);
  expect(css).toMatch(/@utility scroll-fade-sticky/);

  show(
    <div data-mf-chat-thread="" data-testid="thread">
      <A href="https://example.com/a">link text</A>
    </div>,
  );
  const thread = screen.getByTestId('thread');
  expect(thread.matches(unmask[1]!)).toBe(false);
  await userEvent.hover(link());
  await waitFor(() => expect(thread.querySelectorAll('[data-chat-link-tooltip]')).toHaveLength(1));
  expect(document.querySelectorAll('[data-slot="tooltip-content"]:not([data-chat-link-tooltip])')).toHaveLength(0);
  expect(thread.matches(unmask[1]!)).toBe(true);
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(thread.matches(unmask[1]!)).toBe(false));
});

it('is walked with Tab: every link, its Copy, and back; Copy returns to its link on Shift+Tab or Escape', async () => {
  const hrefs = ['https://one.test', 'https://two.test', 'https://three.test'];
  show(
    <>
      <button>before</button>
      <p>
        {hrefs.map((href) => (
          <A key={href} href={href}>
            {href}/
          </A>
        ))}
      </p>
      <button>after</button>
    </>,
  );
  const keys = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  const focused = () => document.activeElement?.textContent;
  const walk = async (steps: number, shift = false) => {
    const stops: (string | null | undefined)[] = [];
    for (let step = 0; step < steps; step++) {
      await keys.tab({ shift });
      stops.push(focused());
    }
    return stops;
  };
  const [one, two, three] = hrefs.map((href) => `${href}/`);
  expect(await walk(3)).toEqual(['before', one, 'Copy']);
  expect(screen.getByRole('tooltip')).toHaveTextContent(hrefs[0]!);
  expect(await walk(2)).toEqual([two, 'Copy']);
  expect(screen.getByRole('tooltip')).toHaveTextContent(hrefs[1]!);
  expect(await walk(3)).toEqual([three, 'Copy', 'after']);
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(await walk(4, true)).toEqual([three, two, one, 'before']);

  expect(await walk(2)).toEqual([one, 'Copy']);
  await keys.keyboard('{Enter}');
  expect(writeText).toHaveBeenCalledWith(hrefs[0]);
  expect(await walk(1, true)).toEqual([one]);
  expect(await walk(1)).toEqual(['Copied']);
  await keys.keyboard('{Escape}');
  expect(focused()).toBe(one);
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(await walk(1)).toEqual([two]);
});

it('a footnote previews and jumps to the note of its own reply, also one that streams in after it', async () => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers();
  const replies = (note?: React.ReactNode) => (
    <>
      <div className="aui-md">
        <p id="fn-1">Another reply’s note</p>
      </div>
      <div className="aui-md">
        <A href="#fn-1" data-footnote-ref="">
          1
        </A>
        {note}
      </div>
    </>
  );
  try {
    const { rerender } = render(replies());
    const marker = screen.getByRole('link', { name: '1' });
    expect(marker).toHaveAccessibleDescription('Footnote unavailable');
    await act(async () =>
      rerender(
        replies(
          <p id="fn-1">
            This reply’s note{' '}
            <A href="#fnref-1" data-footnote-backref="">
              ↩
            </A>
          </p>,
        ),
      ),
    );
    expect(marker).toHaveAccessibleDescription('This reply’s note');
    expect(screen.getByRole('link', { name: '↩' })).not.toHaveAccessibleDescription();

    fireEvent.pointerEnter(marker);
    fireEvent.focus(marker);
    expect(screen.getByRole('tooltip', { name: 'Footnote 1' })).toHaveTextContent('This reply’s note');
    fireEvent.keyDown(marker, { key: 'Escape' });
    // The hover's own timer must not bring back what Escape dismissed.
    act(() => vi.advanceTimersByTime(250));
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(marker);
    expect(document.activeElement).toHaveTextContent('This reply’s note ↩');
  } finally {
    vi.useRealTimers();
  }
});
