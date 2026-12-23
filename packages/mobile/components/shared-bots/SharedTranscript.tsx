import { lazy, Suspense } from 'react';
import { Platform, View } from 'react-native';
import { useUniwind } from 'uniwind';
import { desktopPalette } from '../../theme/desktop-palette.generated';
import { TranscriptFailure } from '../chat/embed/TranscriptFailure';
import { useBotPage, type BotPageProps } from './useBotPage';

const TranscriptWebView = lazy(() =>
  import('../chat/embed/TranscriptWebView').then((module) => ({ default: module.TranscriptWebView })),
);

/** A shared bot's conversation as the app's own transcript shows one. */
export function SharedTranscript(props: BotPageProps) {
  const { web, document, attempt, shown, failure, fail, receive, reload, retry } = useBotPage(props);
  const { content } = desktopPalette[useUniwind().theme === 'dark' ? 'dark' : 'light'];
  if (failure) return <TranscriptFailure failure={failure} retry={retry} />;
  return (
    <View
      accessibilityLabel="Conversation"
      testID="shared-bot-transcript"
      className="flex-1 bg-mv-content"
      // Leave the iOS edge recognizer room beside the WebView's scroll view.
      style={{ paddingStart: Platform.OS === 'ios' ? 12 : 0 }}
    >
      {document !== '' && (
        <Suspense fallback={null}>
          <TranscriptWebView
            key={attempt}
            ref={web}
            document={document}
            onQuote={props.onQuote ?? null}
            style={{ backgroundColor: content, opacity: shown ? 1 : 0 }}
            onMessage={({ nativeEvent }) => receive(nativeEvent.data)}
            onError={() => fail('document')}
            onHttpError={() => fail('document')}
            onContentProcessDidTerminate={reload}
            onRenderProcessGone={reload}
          />
        </Suspense>
      )}
    </View>
  );
}
