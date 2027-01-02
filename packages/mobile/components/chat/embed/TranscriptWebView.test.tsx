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

import { TranscriptWebView } from './TranscriptWebView';

beforeEach(() => vi.clearAllMocks());

it.each([
  ['  the selected words \n', [['the selected words']]],
  ['  ', []],
])('quotes the selection %j as %j', (selectedText, quotes) => {
  const onQuote = vi.fn();
  render(<TranscriptWebView document="http://127.0.0.1:1/transcript.html" onQuote={onQuote} />);
  const item = f.props.menuItems?.find(({ label }) => label === 'Quote');
  act(() => f.props.onCustomMenuSelection?.({ nativeEvent: { ...item!, selectedText } }));
  expect(onQuote.mock.calls).toEqual(quotes);
});
