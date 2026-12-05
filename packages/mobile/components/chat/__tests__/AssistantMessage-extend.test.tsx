import { render } from '@testing-library/react';
import { useEffect } from 'react';
import { expect, it, vi } from 'vitest';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { AssistantMessage } from '../AssistantMessage';

const mounted = vi.hoisted(() => [] as string[]);
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn() }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn(),
  NotificationFeedbackType: { Success: 'success' },
}));
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('../../ui/spin', () => ({ Spin: () => null }));
vi.mock('../ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../AssistantContentParts', () => ({
  AssistantTextContent: () => null,
  AssistantImageContent: ({ block }: { block: { data: string } }) => {
    mounted.push(`image:${block.data}`);
    return null;
  },
  AssistantToolGroupContent: () => null,
  AssistantErrorContent: () => null,
}));
vi.mock('../tools', () => ({
  ToolCardRouter: ({ toolCall }: { toolCall: { id: string } }) => {
    useEffect(() => {
      mounted.push(`tool:${toolCall.id}`);
    }, [toolCall.id]);
    return null;
  },
}));

const tool = (id: string): DisplayContent => ({ type: 'tool_call', id, name: 'Read', input: {}, category: 'default' });

it('keeps the cards a turn already shows mounted when an earlier page adds blocks ahead of them', () => {
  mounted.length = 0;
  const view = render(<AssistantMessage content={[tool('c3'), tool('c4')]} />);
  expect(mounted).toEqual(['tool:c3', 'tool:c4']);

  view.rerender(<AssistantMessage content={[tool('c1'), tool('c2'), tool('c3'), tool('c4')]} />);

  expect(mounted).toEqual(['tool:c3', 'tool:c4', 'tool:c1', 'tool:c2']);
});
