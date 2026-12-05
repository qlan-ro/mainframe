import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { Alert } from 'react-native';
import type { DisplayContent } from '@qlan-ro/mainframe-types';

vi.mock('../../../lib/daemon-client', () => ({ daemonClient: { markAuthRejected: vi.fn() } }));
vi.mock('../../../lib/auth', () => ({
  getActiveToken: vi.fn().mockResolvedValue(null),
  getActiveBaseUrl: vi.fn().mockResolvedValue('https://daemon.example.com'),
}));
vi.mock('../../../lib/tool-images', () => ({ loadToolImage: vi.fn(), peekToolImage: vi.fn() }));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Image = ({ testID, style }: { testID?: string; style?: unknown }) =>
    React.createElement('img', { 'data-testid': testID, style });
  const TouchableOpacity = ({
    children,
    testID,
    onPress,
    style,
  }: {
    children?: React.ReactNode;
    testID?: string;
    onPress?: () => void;
    style?: unknown;
  }) => React.createElement('button', { 'data-testid': testID, onClick: onPress, style }, children);
  return { ...actual, Alert: { alert: vi.fn() }, Image, TouchableOpacity };
});

vi.mock('react-native-reanimated', () => {
  const AnimatedView = ({
    testID,
    style,
    children,
  }: {
    testID?: string;
    style?: unknown;
    children?: React.ReactNode;
  }) => {
    const flat = Array.isArray(style) ? Object.assign({}, ...style) : style;
    return React.createElement('div', { 'data-testid': testID, style: flat }, children);
  };
  return {
    default: { View: AnimatedView },
    useSharedValue: (v: number) => ({ value: v }),
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (v: number) => v,
    withRepeat: (v: number) => v,
    Easing: { linear: (v: number) => v },
  };
});

vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { Check: Icon, Copy: Icon };
});
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));

import { QueueResume } from '../composer/QueueResume';
import { UserMessage } from '../UserMessage';
import { projectDisplayMessages } from '../../../lib/acp/project-display';
import { cancelQueuedSend } from '../../../lib/queued-messages';
import type { QueuedDraft } from '../composer/queued-draft';

const textContent: DisplayContent[] = [{ type: 'text', text: 'Hello there' }];

const chatId = 'chat_1';
const messageId = 'dmsg_0003';
const queueUrl = `https://daemon.example.com/api/chats/${chatId}/queue`;
const messageUrl = `${queueUrl}/${messageId}`;

function mockRequests() {
  const fetch = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ success: true, data: { cancelled: true } }),
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

const head = {
  chatId,
  messageId,
  uuid: 'head',
  content: 'Hello there',
  timestamp: '2026-11-26T00:00:00Z',
  delivery: 'unconfirmed' as const,
  attachmentIds: ['att_1', 'missing', 'broken'],
};
const successor = {
  chatId,
  messageId: 'dmsg_0004',
  uuid: 'tail',
  content: 'Next prompt',
  timestamp: '2026-11-26T00:00:01Z',
};

function queueRows(
  queued: (typeof successor & { pauseReason?: string; heldByWork?: boolean })[],
  onCopyQueued?: (draft: QueuedDraft) => void,
) {
  const rows = projectDisplayMessages({ chatId, queued, items: [], firstSeenAt: () => '' });
  return (
    <>
      {rows.map((row) => (
        <UserMessage
          key={row.id}
          content={row.content}
          isQueued
          chatId={chatId}
          messageId={row.id}
          delivery={typeof row.metadata?.queueDelivery === 'string' ? row.metadata.queueDelivery : undefined}
          pauseReason={typeof row.metadata?.pauseReason === 'string' ? row.metadata.pauseReason : undefined}
          blocked={row.metadata?.queueBlocked === true}
          attachmentIds={Array.isArray(row.metadata?.queueAttachmentIds) ? row.metadata.queueAttachmentIds : undefined}
          onCopyQueued={onCopyQueued}
          onEditQueued={vi.fn()}
          onCancelQueued={() => {
            void cancelQueuedSend(chatId, row.id);
          }}
        />
      ))}
      <QueueResume chatId={chatId} messages={rows} />
    </>
  );
}

it.each([
  ['Mark as sent', 'POST', `${messageUrl}/confirm`],
  ['Remove', 'DELETE', messageUrl],
])('%s lets the next row advance when the updated snapshot arrives', async (action, method, url) => {
  const fetch = mockRequests();
  const { rerender } = render(<>{queueRows([head, successor])}</>);
  expect(screen.getByText('Not confirmed by the agent. It may have been received.')).toBeTruthy();
  expect(screen.getByText('Waiting on the message above')).toBeTruthy();

  fireEvent.click(screen.getAllByRole('button', { name: action })[0]!);
  await waitFor(() => expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({ method })));
  expect(fetch.mock.calls[0]?.[1].body).toBeUndefined();

  rerender(<>{queueRows([successor])}</>);
  expect(screen.queryByText('Hello there')).toBeNull();
  expect(screen.queryByText('Waiting on the message above')).toBeNull();
  expect(screen.getByText('Next prompt')).toBeTruthy();
});

it('copies available attachments, names failures, and leaves the successor waiting', async () => {
  const fetch = mockRequests().mockImplementation(async (url: string) => {
    if (url.endsWith('/missing')) return { ok: false, status: 404 };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: url.endsWith('/broken')
          ? { name: 'broken.png' }
          : { name: 'photo.png', data: 'aGVsbG8=', mediaType: 'image/png' },
      }),
    };
  });
  const onCopyQueued = vi.fn();
  render(<>{queueRows([head, successor], onCopyQueued)}</>);

  fireEvent.click(screen.getByRole('button', { name: 'Copy to composer' }));
  await waitFor(() =>
    expect(onCopyQueued).toHaveBeenCalledWith({
      text: 'Hello there',
      images: [
        { name: 'photo.png', base64: 'aGVsbG8=', mediaType: 'image/png', uri: 'data:image/png;base64,aGVsbG8=' },
      ],
    }),
  );
  expect(Alert.alert).toHaveBeenCalledWith(
    'Copied to the composer. Mark the queued message as sent or remove it, then send the copy.',
    'Could not copy: missing, broken.png',
  );
  expect(fetch.mock.calls.map(([url, init]) => [new Request(url, init).method, url])).toEqual(
    head.attachmentIds.map((id) => ['GET', `https://daemon.example.com/api/chats/${chatId}/attachments/${id}`]),
  );
  expect(screen.getByText('Hello there')).toBeTruthy();
  expect(screen.getByText('Waiting on the message above')).toBeTruthy();
});

it('retries a rejected head and shows the waiting label on a blocked successor', async () => {
  const fetch = mockRequests();
  render(
    <>
      <UserMessage content={textContent} isQueued delivery="rejected" chatId={chatId} messageId={messageId} />
      <UserMessage content={textContent} isQueued blocked chatId={chatId} messageId="dmsg_0004" />
    </>,
  );
  expect(screen.getByText('Waiting on the message above')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      messageUrl,
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ content: 'Hello there' }),
      }),
    ),
  );
});

it('keeps the successor paused after Mark as sent until Resume is pressed', async () => {
  const fetch = mockRequests();
  const pausedHead = { ...head, pauseReason: 'Interrupted' };
  const pausedSuccessor = { ...successor, pauseReason: 'Interrupted' };
  const { rerender } = render(queueRows([pausedHead, pausedSuccessor]));
  expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Mark as sent' }));
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(`${messageUrl}/confirm`, expect.objectContaining({ method: 'POST' })),
  );
  rerender(queueRows([pausedSuccessor]));
  expect(screen.getByText('Paused · Interrupted')).toBeTruthy();
  expect(screen.getByText('Next prompt')).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(`${queueUrl}/resume`, expect.objectContaining({ method: 'POST' })),
  );
});

it('offers Send now with its risk on a head held by background work, for the clicked row', async () => {
  const fetch = mockRequests();
  const held = { pauseReason: 'Waiting for background agents', heldByWork: true };
  render(
    queueRows([
      { ...successor, ...held },
      { ...successor, messageId: 'dmsg_0005', uuid: 'last', ...held },
    ]),
  );
  expect(screen.getAllByText('Paused · Waiting for background agents')).toHaveLength(2);
  expect(screen.getAllByText('Send now may add it to the work still running.')).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      `${queueUrl}/send-now`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ messageId: 'dmsg_0004' }),
      }),
    ),
  );
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('alerts on a stale Send now click without retrying', async () => {
  const fetch = mockRequests().mockResolvedValue(new Response(null, { status: 409 }));
  vi.mocked(Alert.alert).mockClear();
  render(queueRows([{ ...successor, pauseReason: 'Waiting for background agents', heldByWork: true }]));

  fireEvent.click(screen.getByRole('button', { name: 'Send now' }));

  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Could not send the queued message'));
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `${queueUrl}/send-now`,
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ messageId: successor.messageId }),
    }),
  );
});

it('keeps Resume, without the Send now warning, on a pause that is not held by work', () => {
  render(queueRows([{ ...successor, pauseReason: 'Stopped' }]));
  expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull();
  expect(screen.queryByText('Send now may add it to the work still running.')).toBeNull();
});

describe('UserMessage', () => {
  it('renders plain text content without a queued badge', () => {
    const { getByText, queryByText } = render(<UserMessage content={textContent} />);

    expect(getByText('Hello there')).toBeTruthy();
    expect(queryByText('Queued · sends after the current run')).toBeNull();
  });

  it('renders the queued badge and a dashed border when isQueued is true', () => {
    const { getByText, getByTestId } = render(<UserMessage content={textContent} isQueued />);

    expect(getByText('Queued · sends after the current run')).toBeTruthy();
    const bubble = getByTestId('user-message-bubble');
    expect((bubble.style as unknown as { borderStyle: string }).borderStyle).toBe('dashed');
  });

  it('renders a solid border and full opacity when not queued', () => {
    const { getByTestId } = render(<UserMessage content={textContent} />);

    const bubble = getByTestId('user-message-bubble');
    expect((bubble.style as unknown as { borderStyle: string }).borderStyle).toBe('solid');
    expect(bubble.style.opacity).toBe('1');
  });

  it('calls onEditQueued with the message text when Edit is pressed', () => {
    const onEditQueued = vi.fn();
    const { getByTestId } = render(<UserMessage content={textContent} isQueued onEditQueued={onEditQueued} />);

    fireEvent.click(getByTestId('user-message-edit-queued'));

    expect(onEditQueued).toHaveBeenCalledTimes(1);
    expect(onEditQueued).toHaveBeenCalledWith('Hello there');
  });

  it('calls onCancelQueued when Remove is pressed', () => {
    const onCancelQueued = vi.fn();
    const { getByTestId } = render(<UserMessage content={textContent} isQueued onCancelQueued={onCancelQueued} />);

    fireEvent.click(getByTestId('user-message-cancel-queued'));

    expect(onCancelQueued).toHaveBeenCalledTimes(1);
  });

  it('does not render Edit/Cancel actions when not queued', () => {
    const { queryByTestId } = render(
      <UserMessage content={textContent} onEditQueued={vi.fn()} onCancelQueued={vi.fn()} />,
    );

    expect(queryByTestId('user-message-edit-queued')).toBeNull();
    expect(queryByTestId('user-message-cancel-queued')).toBeNull();
  });
});
