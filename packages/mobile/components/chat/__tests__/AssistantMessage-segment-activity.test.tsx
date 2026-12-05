import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AssistantMessage } from '../AssistantMessage';
import { AcpItemAccumulator } from '../../../lib/acp/item-accumulator';
import { projectDisplayMessages } from '../../../lib/acp/project-display';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', async (original) => ({ ...(await original<object>()), Bot: () => <span /> }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../MarkdownText', () => ({ MarkdownText: ({ text }: { text: string }) => <p>{text}</p> }));
vi.mock('../ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../tools', () => ({ ToolCardRouter: () => null }));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));

function addText(acc: AcpItemAccumulator, id: string, streaming = false, parentToolCallId?: string) {
  acc.apply({
    sessionUpdate: 'agent_message',
    messageId: id,
    content: [{ type: 'text', text: id }],
    _meta: { '_mainframe.dev': { created: true, streaming, containerId: 'container', parentToolCallId } },
  });
}
function content(acc: AcpItemAccumulator) {
  return projectDisplayMessages({
    chatId: 'chat',
    items: acc.itemsInOrder,
    queued: [],
    firstSeenAt: () => 'T',
  }).flatMap((message) => message.content);
}
const target = (id: string) =>
  screen.getByTestId(`assistant-segment-activity-${encodeURIComponent(JSON.stringify([id, 0]))}`);

it('uses each projected segment flag through replay and live catch-up while a turn runs', () => {
  const acc = new AcpItemAccumulator({ strictCreation: true });
  acc.setReplaying(true);
  addText(acc, 'history');
  addText(acc, 'replay-stream', true);
  acc.apply({
    sessionUpdate: 'agent_thought',
    messageId: 'thought',
    content: [{ type: 'text', text: 'hidden thinking' }],
    _meta: { '_mainframe.dev': { created: true, streaming: true, containerId: 'container' } },
  });
  acc.apply({ sessionUpdate: 'state_update', state: 'running' });
  acc.setReplaying(false);
  addText(acc, 'live-stream', true);
  render(<AssistantMessage content={content(acc)} />);
  expect(target('history')).toHaveAttribute('data-accessibility-busy', 'false');
  expect(target('replay-stream')).toHaveAttribute('data-accessibility-busy', 'true');
  expect(target('live-stream')).toHaveAttribute('data-accessibility-busy', 'true');
  expect(screen.queryByText('hidden thinking')).toBeNull();
  expect(screen.getAllByTestId(/^assistant-segment-activity-/)).toHaveLength(3);
});

it('keeps the same settled target after streaming metadata removal and earlier leaf deletion', () => {
  const acc = new AcpItemAccumulator();
  addText(acc, 'earlier');
  addText(acc, 'stream', true);
  const view = render(<AssistantMessage content={content(acc)} />);
  const original = target('stream');
  acc.apply({
    sessionUpdate: 'agent_message',
    messageId: 'stream',
    _meta: { '_mainframe.dev': { containerId: 'container' } },
  });
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'earlier', content: [], _meta: null });
  view.rerender(<AssistantMessage content={content(acc)} />);
  expect(target('stream')).toBe(original);
  expect(original).toHaveAttribute('data-accessibility-busy', 'false');
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'stream', content: [], _meta: null });
  view.rerender(<AssistantMessage content={content(acc)} />);
  expect(screen.queryByTestId(/^assistant-segment-activity-/)).toBeNull();
});

function addTask(acc: AcpItemAccumulator, id: string, parentToolCallId?: string) {
  acc.apply({
    sessionUpdate: 'tool_call_update',
    toolCallId: id,
    title: 'Task',
    kind: 'think',
    status: 'in_progress',
    rawInput: {},
    _meta: { '_mainframe.dev': { created: true, subagent: true, parentToolCallId } },
  });
}
it('updates independent nested streams and retains child identity when a preceding leaf disappears', () => {
  const acc = new AcpItemAccumulator({ strictCreation: true });
  acc.setReplaying(true);
  addTask(acc, 'outer');
  addTask(acc, 'inner', 'outer');
  addText(acc, 'earlier', false, 'outer');
  addText(acc, 'first', true, 'outer');
  addText(acc, 'second', true, 'inner');
  const view = render(<AssistantMessage content={content(acc)} />);
  expect(screen.queryByTestId(/^assistant-segment-activity-/)).toBeNull();
  fireEvent.click(screen.getByTestId('mf-task-group-header'));
  fireEvent.click(screen.getAllByTestId('mf-task-group-header')[1]!);
  const first = target('first');
  expect(first).toHaveAttribute('data-accessibility-busy', 'true');
  expect(target('second')).toHaveAttribute('data-accessibility-busy', 'true');
  addText(acc, 'first', false, 'outer');
  acc.apply({ sessionUpdate: 'agent_message', messageId: 'earlier', content: [], _meta: null });
  view.rerender(<AssistantMessage content={content(acc)} />);
  expect(target('first')).toBe(first);
  expect(first).toHaveAttribute('data-accessibility-busy', 'false');
  expect(target('second')).toHaveAttribute('data-accessibility-busy', 'true');
});

it('leaves legacy and gallery text without an activity target', () => {
  render(<AssistantMessage content={[{ type: 'text', text: 'legacy text' }]} />);
  expect(screen.getByTestId('assistant-message-text')).toHaveTextContent('legacy text');
  expect(screen.queryByTestId(/^assistant-segment-activity-/)).toBeNull();
});
