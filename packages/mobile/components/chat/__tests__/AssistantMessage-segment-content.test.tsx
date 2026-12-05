import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { MvSelectableTextProps } from '../../../modules/mv-selectable-text';
import { Linking } from 'react-native';
import { AssistantMessage } from '../AssistantMessage';
import { projectDisplayMessages } from '../../../lib/acp/project-display';
import { message } from '../../../lib/acp/__tests__/projection-fixtures';
import { useComposerQuoteStore } from '../../../store/composer-quote';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../tools', () => ({ ToolCardRouter: () => null }));
const clipboard = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('expo-clipboard', () => ({ setStringAsync: clipboard }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));
vi.mock('../../../modules/mv-selectable-text', () => ({
  MvSelectableText: ({ runs, testID, onQuote, onLinkPress }: MvSelectableTextProps) => (
    <section data-testid={testID}>
      {runs.map((run, index) =>
        run.link ? (
          <button key={index} onClick={() => onLinkPress?.(run.link!)}>
            {run.text}
          </button>
        ) : (
          <span key={index}>{run.text}</span>
        ),
      )}
      <button data-testid="native-quote" onClick={() => onQuote?.('selected passage')}>
        Quote selection
      </button>
    </section>
  ),
}));
function projectedText(text: string, streaming = true) {
  return projectDisplayMessages({
    chatId: 'chat',
    items: [message('text-item', text, { streaming })],
    queued: [],
    firstSeenAt: () => 'T',
  })[0]!.content;
}
beforeEach(() => {
  clipboard.mockClear();
  Linking.openURL = vi.fn().mockResolvedValue(undefined);
  useComposerQuoteStore.getState().clearQuote();
});

it('keeps selectable paragraphs and headings outside the labelled accessible sibling', () => {
  render(<AssistantMessage content={projectedText('# Heading\n\nParagraph content')} />);
  const target = screen.getByTestId(/^assistant-segment-activity-/);
  const wrapper = screen.getByTestId('assistant-message-text');
  expect(wrapper).toHaveAttribute('data-accessible', 'false');
  expect(target).toHaveAttribute('data-accessible', 'true');
  expect(target).toBeEmptyDOMElement();
  for (const paragraph of screen.getAllByTestId('markdown-paragraph')) {
    expect(paragraph.closest('[data-accessible="true"]')).toBeNull();
    expect(wrapper).toContainElement(paragraph);
    expect(target).not.toContainElement(paragraph);
  }
});

it.each(['[docs](https://example.com/docs)', '# [docs](https://example.com/docs)'])(
  'preserves native link and Quote callbacks for %s',
  (text) => {
    render(<AssistantMessage content={projectedText(text)} />);
    const native = screen.getByTestId('markdown-paragraph');
    fireEvent.click(within(native).getByRole('button', { name: 'docs' }));
    expect(Linking.openURL).toHaveBeenCalledWith('https://example.com/docs');
    fireEvent.click(within(native).getByTestId('native-quote'));
    expect(useComposerQuoteStore.getState().quote).toBe('selected passage');
    expect(native.closest('[data-accessible="true"]')).toBeNull();
  },
);

it.each([
  ['- [nested](https://example.com/nested)', 'markdown-list'],
  ['> [nested](https://example.com/nested)', 'markdown-quote'],
])('opens links inside the native view for %s, outside the accessible sibling', (text, testID) => {
  render(<AssistantMessage content={projectedText(text)} />);
  const native = screen.getByTestId(testID);
  fireEvent.click(within(native).getByRole('button', { name: 'nested' }));
  expect(Linking.openURL).toHaveBeenCalledWith('https://example.com/nested');
  fireEvent.click(within(native).getByTestId('native-quote'));
  expect(useComposerQuoteStore.getState().quote).toBe('selected passage');
  expect(native.closest('[data-accessible="true"]')).toBeNull();
});

it('keeps code copy and assistant copy outside activity grouping with their original payloads', () => {
  const text = 'Some text\n\n```ts\nconst answer = 42;\n```';
  // Copy waits for the turn to settle, so this one is no longer streaming.
  render(<AssistantMessage content={projectedText(text, false)} />);
  const code = screen.getByTestId('markdown-copy-code');
  const assistant = screen.getByTestId('assistant-message-copy');
  fireEvent.click(code);
  expect(clipboard).toHaveBeenLastCalledWith('const answer = 42;\n');
  fireEvent.click(assistant);
  expect(clipboard).toHaveBeenLastCalledWith(text);
  expect(code.closest('[data-accessible="true"]')).toBeNull();
  expect(assistant.closest('[data-accessible="true"]')).toBeNull();
});
