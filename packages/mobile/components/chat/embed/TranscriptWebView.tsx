import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Platform } from 'react-native';
import { WebView } from 'react-native-webview';
import type { WebViewProps } from 'react-native-webview';
import { copyText } from '../../../lib/copy';
import { setComposerQuote } from '../../../store/composer-quote';
import { embedNavigationAllowed } from '../../../lib/transcript-bridge';

// iOS adds these beside its own items (patches/react-native-webview); Android shows only these.
const COPY = Platform.OS === 'ios' ? [] : [{ key: 'copy', label: 'Copy' }];
const SELECTION_MENU = [{ key: 'quote', label: 'Quote' }, ...COPY];
const CLEAR_SELECTION = 'window.getSelection()?.removeAllRanges(); true;';

type Props = WebViewProps & {
  document: string;
  /** Null where there is nothing to quote into. */
  onQuote?: ((text: string) => void) | null;
};

export const TranscriptWebView = forwardRef<WebView<unknown>, Props>(function TranscriptWebView(
  { document, onQuote = setComposerQuote, ...props },
  ref,
) {
  const web = useRef<WebView<unknown>>(null);
  useImperativeHandle(ref, () => web.current!);
  const onSelectionMenu: WebViewProps['onCustomMenuSelection'] = ({ nativeEvent }) => {
    const text = nativeEvent.selectedText.trim();
    if (!text) return;
    if (nativeEvent.key === 'copy') void copyText(text);
    else onQuote?.(text);
    web.current?.injectJavaScript(CLEAR_SELECTION);
  };
  return (
    <WebView<unknown>
      {...props}
      ref={web}
      menuItems={onQuote ? SELECTION_MENU : COPY.length ? COPY : undefined}
      onCustomMenuSelection={onSelectionMenu}
      source={{ uri: document }}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={(request) => embedNavigationAllowed(document, request)}
      onOpenWindow={() => undefined}
      setSupportMultipleWindows
      webviewDebuggingEnabled={process.env.EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS === '1'}
      allowFileAccess={false}
      sharedCookiesEnabled={false}
      thirdPartyCookiesEnabled={false}
      mixedContentMode="never"
    />
  );
});
