import { forwardRef, useImperativeHandle, useRef } from 'react';
import { Platform } from 'react-native';
import { WebView } from 'react-native-webview';
import type { WebViewProps } from 'react-native-webview';
import { copyText } from '../../../lib/copy';
import { setComposerQuote } from '../../../store/composer-quote';
import { embedNavigationAllowed } from '../../../lib/transcript-bridge';

// iOS adds these beside its own items (patches/react-native-webview); Android shows only these.
const SELECTION_MENU = [
  { key: 'quote', label: 'Quote' },
  ...(Platform.OS === 'ios' ? [] : [{ key: 'copy', label: 'Copy' }]),
];
const CLEAR_SELECTION = 'window.getSelection()?.removeAllRanges(); true;';

export const TranscriptWebView = forwardRef<WebView<unknown>, WebViewProps & { document: string }>(
  function TranscriptWebView({ document, ...props }, ref) {
    const web = useRef<WebView<unknown>>(null);
    useImperativeHandle(ref, () => web.current!);
    const onSelectionMenu: WebViewProps['onCustomMenuSelection'] = ({ nativeEvent }) => {
      const text = nativeEvent.selectedText.trim();
      if (!text) return;
      if (nativeEvent.key === 'copy') void copyText(text);
      else setComposerQuote(text);
      web.current?.injectJavaScript(CLEAR_SELECTION);
    };
    return (
      <WebView<unknown>
        {...props}
        ref={web}
        menuItems={SELECTION_MENU}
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
  },
);
