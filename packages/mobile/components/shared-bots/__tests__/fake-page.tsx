import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { WebViewProps } from 'react-native-webview';
import type { embedBotChat } from '@qlan-ro/mainframe-client-core/embed/bridge';

type Chat = ReturnType<typeof embedBotChat.parse>;

/** The transcript page as the phone sees it: it answers commands, and shows the rows it was last sent. */
export const WebView = forwardRef(function FakePage({ onMessage }: WebViewProps, ref) {
  const [chat, setChat] = useState<Chat>();
  const secret = useRef<string>(undefined);
  const post = (event: object) =>
    onMessage?.({ nativeEvent: { data: JSON.stringify({ version: 1, secret: secret.current, ...event }) } } as never);
  useImperativeHandle(ref, () => ({
    injectJavaScript(script: string) {
      const command = JSON.parse(/mainframeTranscriptReceive\?\.\((.*)\); true;$/.exec(script)![1]!);
      secret.current = command.secret;
      setChat(command.chat);
      queueMicrotask(() => post({ type: 'result', requestId: command.requestId, ok: true }));
    },
  }));
  useEffect(() => post({ type: 'ready' }), []);
  const act = (markdown: string) =>
    post({ type: 'message-actions', chatId: 'shared-bot', text: markdown.replaceAll('*', ''), markdown });
  const request = chat?.request;
  const answer = (value: string) => post({ type: 'bot-answer', id: 'ask1', answer: value });
  return (
    <div data-testid="fake-page">
      {request && 'note' in request && <p>{request.note}</p>}
      {request && 'id' in request && (
        <div data-testid="request" data-attempt={request.attempt}>
          {request.toolName} {request.input ? JSON.stringify(request.input) : 'loading'}
          <button onClick={() => answer('allow')}>Allow once</button>
          <button onClick={() => answer('deny')}>Reject</button>
        </div>
      )}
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
