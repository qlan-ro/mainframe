import { render, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TranscriptContainer } from './TranscriptHost';

const state = vi.hoisted(() => ({
  fontScale: 1,
  colorScheme: 'light',
  injectJavaScript: vi.fn(),
  mount: vi.fn(),
}));

vi.mock('react-native', async (original) => ({
  ...(await original<object>()),
  I18nManager: { isRTL: false },
  AppState: { addEventListener: () => ({ remove: vi.fn() }) },
  useWindowDimensions: () => ({ fontScale: state.fontScale }),
}));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: state.colorScheme }) }));
vi.mock('../../../store/servers', () => ({
  useServersStore: (select: (value: object) => unknown) =>
    select({ activeId: 'paired', servers: [{ id: 'paired', host: 'https://daemon.example' }] }),
}));
vi.mock('../../../lib/token-store', () => ({ useTokenRevisions: () => 0 }));
vi.mock('./useTranscriptDocument', () => ({
  useTranscriptDocument: () => ({ document: 'http://127.0.0.1:39827/transcript.html', failed: false }),
}));
vi.mock('./useTranscriptBridge', () => {
  const web = { current: { injectJavaScript: state.injectJavaScript } };
  return { useTranscriptBridge: () => ({ state: { chatId: 'active', load: 'ready' }, web }) };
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
  const view = render(<TranscriptContainer enabled>{null}</TranscriptContainer>);
  const webview = await view.findByTestId('transcript-webview');
  await waitFor(() => expect(state.mount).toHaveBeenCalledOnce());
  state.injectJavaScript.mockClear();
  state.fontScale = 1.5;
  state.colorScheme = 'dark';
  view.rerender(<TranscriptContainer enabled>{null}</TranscriptContainer>);
  expect(view.getByTestId('transcript-webview')).toBe(webview);
  expect(state.mount).toHaveBeenCalledOnce();
  expect(state.injectJavaScript).toHaveBeenCalledWith(expect.stringContaining("fontSize = '150%'"));
  expect(state.injectJavaScript).toHaveBeenCalledWith(expect.stringContaining("toggle('dark', true)"));
});
