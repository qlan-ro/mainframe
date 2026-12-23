import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import type { WebViewProps } from 'react-native-webview';
import type { embedBotChat } from '@qlan-ro/mainframe-client-core/embed/bridge';

type Chat = ReturnType<typeof embedBotChat.parse>;

/** The transcript page as the phone sees it: it answers commands, and shows the rows it was last sent. */
export const WebView = forwardRef(function FakePage({ onMessage }: WebViewProps, ref) {
  const [chat, setChat] = useState<Chat>();
  const post = (event: object) =>
    onMessage?.({ nativeEvent: { data: JSON.stringify({ version: 1, ...event }) } } as never);
  useImperativeHandle(ref, () => ({
    injectJavaScript(script: string) {
      const command = JSON.parse(/mainframeTranscriptReceive\?\.\((.*)\); true;$/.exec(script)![1]!);
      setChat(command.chat);
      queueMicrotask(() => post({ type: 'result', requestId: command.requestId, ok: true }));
    },
  }));
  useEffect(() => post({ type: 'ready' }), []);
  const act = (markdown: string) =>
    post({ type: 'message-actions', chatId: 'shared-bot', text: markdown.replaceAll('*', ''), markdown });
  return (
    <div data-testid="fake-page">
      {chat?.rows.map(({ id, text, stopped }) => (
        <p key={id} data-testid={`row-${id}`}>
          <span>{text}</span>
          {stopped && ' Stopped'}
          <button onClick={() => act(text)}>Actions of {text}</button>
        </p>
      ))}
    </div>
  );
});
