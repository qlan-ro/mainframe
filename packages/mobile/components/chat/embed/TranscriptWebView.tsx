import { forwardRef } from 'react';
import { WebView } from 'react-native-webview';
import type { WebViewProps } from 'react-native-webview';
import { embedNavigationAllowed } from '../../../lib/transcript-bridge';

export const TranscriptWebView = forwardRef<WebView<unknown>, WebViewProps & { document: string }>(
  function TranscriptWebView({ document, ...props }, ref) {
    return (
      <WebView<unknown>
        {...props}
        ref={ref}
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
