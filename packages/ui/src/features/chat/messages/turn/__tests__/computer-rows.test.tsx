/** What a Mac app was used for: one line a call, never its picture or what was typed. */
import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, failed, text, tool, user } from './fixtures';
import { header, row, show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold', showRunningSteps: true }));

const call = (id: string, name: string, over: object) =>
  tool({ toolCallId: id, toolName: `mcp__mainframe__computer_${name}`, args: {}, ...over });

it('is one line without anything to open, and opens only on why a call did not work', () => {
  const picture = { content: 'Looked at Notes', images: [{ data: 'AA', mediaType: 'image/png' }] };
  const reason = 'computer_unavailable: The person is using the app. Wait a few seconds, then look again.';
  const parts = [
    call('look', 'observe', { result: picture }),
    text('It has a draft.'),
    call('press', 'act', { args: { actionCount: 2 }, result: 'Typed text, then result unknown' }),
    text('Once more.'),
    call('again', 'act', { args: { actionCount: 1 }, ...failed, result: reason }),
    text('Another app then.'),
    call('ask', 'request_app', { args: { app: 'com.apple.Notes' }, ...failed, result: 'The person said no. Stop.' }),
  ];
  show([user('Hi'), assistant([...parts, text('ok')], 'a')]);
  fireEvent.click(header());

  expect(row('look')).toHaveTextContent('Looked at Notes');
  expect(row('press')).toHaveTextContent('Typed text');
  expect(screen.getByTestId('chat-row-press-receipt')).toHaveTextContent('result unknown');
  expect(row('press')).not.toHaveTextContent('actionCount');
  expect(screen.getByTestId('chat-row-ask-receipt')).toHaveTextContent('you said no');
  for (const id of ['look', 'press', 'ask']) expect(screen.queryByTestId(`chat-row-${id}-toggle`)).toBeNull();
  expect(screen.queryByTestId('chat-tool-images')).toBeNull();

  const toggle = screen.getByTestId('chat-row-again-toggle');
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
  expect(screen.getByTestId('chat-tool-error')).toHaveTextContent('The person is using the app');
});
