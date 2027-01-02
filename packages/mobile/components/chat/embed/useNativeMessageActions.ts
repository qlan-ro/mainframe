import { useLayoutEffect, useRef, type RefObject } from 'react';
import { ActionSheetIOS, Alert, Platform } from 'react-native';
import { selectionAsync } from 'expo-haptics';
import type { WebView } from 'react-native-webview';
import type { EmbedEvent } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { copyText } from '../../../lib/copy';
import { readAloud } from '../../../lib/voice/read-aloud';
import { setComposerQuote } from '../../../store/composer-quote';

type Actions = Extract<EmbedEvent, { type: 'message-actions' | 'link-actions' }>;
type Item = { text: string; onPress: () => void };

/** Where a reply's actions go, when not to its chat. Without `quote`, quoting isn't offered. */
type Replies = {
  quote?: (markdown: string) => void;
  /** The conversation it is read aloud in, when the page's own id for it isn't the phone's. */
  readAs?: string;
};

export function useNativeMessageActions(
  document: string,
  generation: string,
  opened: RefObject<string>,
  web: RefObject<WebView<unknown> | null>,
  chatId?: string,
  replies?: Replies,
) {
  const active = useRef<object | undefined>(undefined);
  useLayoutEffect(() => {
    active.current = {};
    return () => {
      active.current = undefined;
    };
  }, [document, generation, chatId]);

  return (event: Actions) => {
    const page = active.current;
    const valid = () => page && page === active.current && event.chatId === chatId && event.chatId === opened.current;
    if (!valid()) return;
    if (event.type === 'message-actions' && event.action) {
      if (!event.markdown.trim()) return;
      if (event.action === 'copy') void copyText(event.text);
      else void readAloud(replies?.readAs ?? event.chatId, event.markdown);
      return;
    }
    const runInPage = (id: string, index: number) =>
      web.current?.injectJavaScript(
        `if (location.href === ${JSON.stringify(document)}) window.mainframeTranscriptAction?.(${JSON.stringify(id)}, ${index}); true;`,
      );
    const items = sheetItems(
      event,
      runInPage,
      replies ?? { quote: (markdown) => setComposerQuote(event.chatId, markdown) },
    ).map((item) => ({
      ...item,
      onPress: () => {
        if (valid()) item.onPress();
      },
    }));
    if (!items.length) return;
    void selectionAsync().catch(() => undefined);
    showActions(items, event.type === 'link-actions' ? event.title : undefined);
  };
}

function sheetItems(
  event: Actions,
  runInPage: (id: string, index: number) => void,
  { quote, readAs }: Replies,
): Item[] {
  if (event.type === 'link-actions')
    return event.items.map(({ label, copy }, index) => ({
      text: label,
      onPress: () => (copy === undefined ? runInPage(event.id, index) : void copyText(copy)),
    }));
  const { chatId, text, markdown, bookmark } = event;
  const items: Item[] = markdown.trim()
    ? [
        { text: 'Copy message', onPress: () => void copyText(text) },
        { text: 'Copy as Markdown', onPress: () => void copyText(markdown) },
        { text: 'Read aloud', onPress: () => void readAloud(readAs ?? chatId, markdown) },
        ...(quote ? [{ text: 'Quote into composer', onPress: () => quote(markdown) }] : []),
      ]
    : [];
  if (bookmark) items.push({ text: bookmark.label, onPress: () => runInPage(bookmark.id, 0) });
  return items;
}

function showActions(items: Item[], title?: string) {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        options: [...items.map((item) => item.text), 'Cancel'],
        cancelButtonIndex: items.length,
      },
      (index) => items[index]?.onPress(),
    );
    return;
  }
  const alert = (buttons: Item[]) =>
    Alert.alert(title ? 'Link actions' : 'Message actions', title, buttons, { cancelable: true });
  const [first, ...more] = items;
  alert(items.length <= 3 ? items : [first, { text: 'More', onPress: () => alert(more) }]);
}
