import { useContext } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NativeLinkActions } from '@/features/chat/links/native-link-actions';
import { NativeActions } from './NativeActions';

afterEach(() => {
  delete window.ReactNativeWebView;
});

it('sends a held link’s actions to the phone, and runs only the latest sheet’s choice, once', () => {
  const open = vi.fn();
  const postMessage = vi.fn();
  window.ReactNativeWebView = { postMessage };
  function Link() {
    const show = useContext(NativeLinkActions)!;
    const actions = [
      { label: 'Copy link', copy: 'https://x.dev' },
      { label: 'Open', run: open },
    ];
    return <button onClick={() => show('https://x.dev', actions)}>link</button>;
  }
  render(
    <NativeActions chatId="chat">
      <Link />
    </NativeActions>,
  );
  const hold = () => {
    fireEvent.click(screen.getByRole('button'));
    return JSON.parse(postMessage.mock.lastCall![0]);
  };
  const stale = hold();
  const event = hold();
  expect(event).toEqual({
    version: 1,
    type: 'link-actions',
    chatId: 'chat',
    id: expect.any(String),
    title: 'https://x.dev',
    items: [{ label: 'Copy link', copy: 'https://x.dev' }, { label: 'Open' }],
  });
  window.mainframeTranscriptAction?.(stale.id, 1);
  expect(open).not.toHaveBeenCalled();
  window.mainframeTranscriptAction?.(event.id, 1);
  window.mainframeTranscriptAction?.(event.id, 1);
  expect(open).toHaveBeenCalledOnce();
});
