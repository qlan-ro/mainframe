import { act, render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TranscriptContainer, useTranscriptHost } from './TranscriptHost';

vi.mock('react-native-teleport', () => ({
  PortalProvider: ({ children }: React.PropsWithChildren) => children,
  Portal: ({ children, hostName }: React.PropsWithChildren<{ hostName: string }>) => (
    <div data-testid="portal" data-host={hostName}>
      {children}
    </div>
  ),
}));

const state = vi.hoisted(() => ({
  server: 'paired',
  selected: vi.fn(),
  fontScale: 1,
  colorScheme: 'light',
  injectJavaScript: vi.fn(),
  mount: vi.fn(),
}));

vi.mock('react-native', async (original) => ({
  ...(await original<object>()),
  I18nManager: { isRTL: false },
  AppState: { addEventListener: () => ({ remove: vi.fn() }) },
  useWindowDimensions: () => ({ fontScale: state.fontScale, width: 402, height: 874 }),
}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: state.colorScheme }) }));
vi.mock('../../../store/servers', () => ({
  useServersStore: (select: (value: object) => unknown) =>
    select({ activeId: state.server, servers: [{ id: state.server, host: 'https://daemon.example' }] }),
}));
vi.mock('../../../store/composer-quote', () => ({ setComposerQuote: vi.fn() }));
vi.mock('../../../lib/token-store', () => ({ useTokenRevisions: () => 0 }));
vi.mock('./useTranscriptDocument', () => ({
  useTranscriptDocument: () => ({ document: 'http://127.0.0.1:39827/transcript.html', failed: false }),
}));
vi.mock('./useTranscriptBridge', () => {
  const web = { current: { injectJavaScript: state.injectJavaScript } };
  return {
    useTranscriptBridge: (_document: string, chatId?: string) => {
      state.selected(chatId);
      return { state: { chatId: 'active', load: 'ready' }, web };
    },
  };
});
vi.mock('./TranscriptWebView', async () => {
  const { useEffect } = await import('react');
  return {
    TranscriptWebView: () => {
      useEffect(() => {
        state.mount();
      }, []);
      return <div data-testid="transcript-webview" />;
    },
  };
});

it('applies theme and text size to the existing WebView', async () => {
  const view = render(<TranscriptContainer>{null}</TranscriptContainer>);
  const webview = await view.findByTestId('transcript-webview');
  await waitFor(() => expect(state.mount).toHaveBeenCalledOnce());
  state.injectJavaScript.mockClear();
  state.fontScale = 1.5;
  state.colorScheme = 'dark';
  view.rerender(<TranscriptContainer>{null}</TranscriptContainer>);
  expect(view.getByTestId('transcript-webview')).toBe(webview);
  expect(state.mount).toHaveBeenCalledOnce();
  expect(state.injectJavaScript).toHaveBeenCalledWith(expect.stringContaining("fontSize = '150%'"));
  expect(state.injectJavaScript).toHaveBeenCalledWith(expect.stringContaining("toggle('dark', true)"));
});

it('moves the warmed WebView into the route slot without remounting', async () => {
  let host: ReturnType<typeof useTranscriptHost>;
  function Probe() {
    host = useTranscriptHost();
    return null;
  }

  const view = render(
    <TranscriptContainer>
      <Probe />
    </TranscriptContainer>,
  );
  const webview = await view.findByTestId('transcript-webview');
  let release: () => void;
  act(() => {
    release = host.activate('active', 'fictional-route');
  });
  expect(view.queryByTestId('portal')).toHaveAttribute('data-host', 'fictional-route');
  expect(view.getByTestId('transcript-webview')).toBe(webview);

  act(() => release());
  expect(view.getByTestId('portal')).not.toHaveAttribute('data-host', 'fictional-route');
  expect(view.getByTestId('transcript-webview')).toBe(webview);
});

it('parks the WebView at window size below the navigation stack', async () => {
  const view = render(
    <TranscriptContainer>
      <div data-testid="stack" />
    </TranscriptContainer>,
  );
  await view.findByTestId('transcript-webview');
  const park = view.getByTestId('portal').parentElement;
  expect(park).toHaveStyle({ width: '402px', height: '874px', pointerEvents: 'none' });
  expect(park).toHaveAttribute('data-important-for-accessibility', 'no-hide-descendants');
  expect(park?.nextElementSibling).toBe(view.getByTestId('stack'));
});

it('does not open a departing worker’s chat on the next worker', async () => {
  let host: ReturnType<typeof useTranscriptHost>;
  function Probe() {
    host = useTranscriptHost();
    return null;
  }
  const tree = () => (
    <TranscriptContainer>
      <Probe />
    </TranscriptContainer>
  );
  const view = render(tree());
  await view.findByTestId('transcript-webview');
  act(() => {
    host.activate('active', 'bot');
  });
  expect(view.getByTestId('portal')).toHaveAttribute('data-host', 'bot');
  state.selected.mockClear();
  state.server = 'second';
  view.rerender(tree());
  expect(view.getByTestId('portal')).not.toHaveAttribute('data-host');
  expect(state.selected).not.toHaveBeenCalledWith('active');
});
