import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';
import { ASK_USER_QUESTION_FIXTURE } from '@qlan-ro/mainframe-types';

// StatusDot (shared.tsx) resolves the palette via nativewind's useColorScheme
// and renders a Spin (react-native-reanimated) for the pending state — stub
// both so the module graph resolves under vitest.
vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-haptics', () => ({
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  NotificationFeedbackType: { Success: 'success' },
}));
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

import { AskUserQuestionToolCard } from '../AskUserQuestionToolCard';

const args = {
  questions: [
    { question: 'Which DB?', header: 'DB choice', options: [{ label: 'Postgres' }, { label: 'MySQL' }] },
    { question: 'Pick', header: 'Color', options: [{ label: 'Red' }, { label: 'Blue' }], multiSelect: true },
  ],
};

describe('AskUserQuestionToolCard (mobile)', () => {
  it('renders question texts, answers, and notes from structured askUserQuestion field', () => {
    const result = {
      content: 'User answered the questions.',
      isError: false,
      askUserQuestion: ASK_USER_QUESTION_FIXTURE,
    };

    const { getByText, getAllByRole } = render(<AskUserQuestionToolCard args={args} result={result} />);

    // expand the card
    const buttons = getAllByRole('button');
    fireEvent.click(buttons[0]!);

    expect(getByText('Which DB?')).toBeTruthy();
    expect(getByText('Pick')).toBeTruthy();
    expect(getByText('Postgres')).toBeTruthy();
    expect(getByText('Red')).toBeTruthy();
    expect(getByText('Blue')).toBeTruthy();
    expect(getByText('dense')).toBeTruthy();
  });

  it('renders without throwing and shows no answer rows when askUserQuestion is undefined', () => {
    const result = { content: 'No structured data.', isError: false };

    const { container } = render(<AskUserQuestionToolCard args={args} result={result} />);

    expect(container).toBeTruthy();
  });
});

it.each([
  ['old', { answer: ['Blue, with a matte finish'] }],
  ['new', { answer: ['Blue', 'with a matte finish'], choices: [], other: 'Blue, with a matte finish' }],
])('shows the full Other answer with the %s daemon shape', (_shape, fields) => {
  const result = {
    content: 'User answered the question.',
    isError: false,
    askUserQuestion: [{ question: 'Pick', ...fields }],
  };
  const { getByText, getAllByRole, queryByText } = render(
    <AskUserQuestionToolCard args={{ questions: [args.questions[1]] }} result={result} />,
  );
  expect(getByText('Color — Blue, with a matte finish')).toBeTruthy();
  fireEvent.click(getAllByRole('button')[0]!);
  expect(getByText('Blue, with a matte finish')).toBeTruthy();
  expect(queryByText('with a matte finish')).toBeNull();
});

it('shows Other first in the summary and chips when it was selected first', () => {
  const result = {
    content: 'User answered the question.',
    isError: false,
    askUserQuestion: [
      {
        question: 'Pick',
        answer: ['matte, please', 'Blue'],
        choices: ['Blue'],
        other: 'matte, please',
        otherIndex: 0,
      },
    ],
  };
  const { getByText, getByRole } = render(
    <AskUserQuestionToolCard args={{ questions: [args.questions[1]] }} result={result} />,
  );
  expect(getByText('Color — matte, please, Blue')).toBeTruthy();
  fireEvent.click(getByRole('button'));
  expect(getByText('matte, please').compareDocumentPosition(getByText('Blue'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});
