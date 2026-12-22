import { act, render } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { WebViewProps } from 'react-native-webview';

const f = vi.hoisted(() => ({ props: {} as WebViewProps, inject: vi.fn() }));
vi.mock('react-native-webview', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  return {
    WebView: forwardRef(function WebView(props: WebViewProps, ref) {
      f.props = props;
      useImperativeHandle(ref, () => ({ injectJavaScript: f.inject }));
      return null;
    }),
  };
});
vi.mock('../../../lib/copy', () => ({ copyText: vi.fn() }));

import { useComposerQuoteStore } from '../../../store/composer-quote';
import { TranscriptWebView } from './TranscriptWebView';

beforeEach(() => {
  vi.clearAllMocks();
  useComposerQuoteStore.setState({ quote: null });
});

it.each([
  ['  the selected words \n', 'the selected words'],
  ['  ', null],
])('quotes the selection %j into the composer as %j', (selectedText, quote) => {
  render(<TranscriptWebView document="http://127.0.0.1:1/transcript.html" />);
  const item = f.props.menuItems?.find(({ label }) => label === 'Quote');
  act(() => f.props.onCustomMenuSelection?.({ nativeEvent: { ...item!, selectedText } }));
  expect(useComposerQuoteStore.getState().quote).toBe(quote);
});
