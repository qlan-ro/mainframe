import { useLayoutEffect, useRef, type RefObject } from 'react';
import { ActionSheetIOS, Alert, Platform } from 'react-native';
import { selectionAsync } from 'expo-haptics';
import type { WebView } from 'react-native-webview';
import type { EmbedEvent } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { copyText } from '../../../lib/copy';
import { setComposerQuote } from '../../../store/composer-quote';

type MessageActions = Extract<EmbedEvent, { type: 'message-actions' }>;

export function useNativeMessageActions(
  document: string,
  generation: string,
  opened: RefObject<string>,
  web: RefObject<WebView<unknown> | null>,
  chatId?: string,
) {
  const active = useRef<object | undefined>(undefined);
  useLayoutEffect(() => {
    active.current = {};
    return () => {
      active.current = undefined;
    };
  }, [document, generation, chatId]);

  return ({ chatId: source, text, markdown, bookmark }: MessageActions) => {
    const page = active.current;
    const valid = () => page && page === active.current && source === chatId && source === opened.current;
    if (!valid()) return;
    const items = markdown.trim()
      ? [
          { text: 'Copy message', onPress: () => void copyText(text) },
          { text: 'Copy as Markdown', onPress: () => void copyText(markdown) },
          { text: 'Quote into composer', onPress: () => setComposerQuote(markdown) },
        ]
      : [];
    if (bookmark)
      items.push({
        text: bookmark.label,
        onPress: () =>
          web.current?.injectJavaScript(
            `if (location.href === ${JSON.stringify(document)}) window.mainframeTranscriptBookmark?.(${JSON.stringify(bookmark.id)}); true;`,
          ),
      });
    const guarded = items.map((item) => ({
      ...item,
      onPress: () => {
        if (valid()) item.onPress();
      },
    }));
    if (!guarded.length) return;
    void selectionAsync().catch(() => undefined);
    showMessageActions(guarded);
  };
}

function showMessageActions(items: { text: string; onPress: () => void }[]) {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options: [...items.map((item) => item.text), 'Cancel'],
        cancelButtonIndex: items.length,
      },
      (index) => items[index]?.onPress(),
    );
    return;
  }
  const options = { cancelable: true };
  if (items.length <= 3) {
    Alert.alert('Message actions', undefined, items, options);
    return;
  }
  const [copy, ...more] = items;
  Alert.alert(
    'Message actions',
    undefined,
    [copy, { text: 'More', onPress: () => Alert.alert('Message actions', undefined, more, options) }],
    options,
  );
}
