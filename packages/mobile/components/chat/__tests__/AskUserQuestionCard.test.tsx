import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import React from 'react';
import type { ControlRequest } from '@qlan-ro/mainframe-types';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));
vi.mock('lucide-react-native', () => {
  const Icon = ({ testID }: { testID?: string }) => React.createElement('span', { 'data-testid': testID });
  return { HelpCircle: Icon };
});
vi.mock('expo-haptics', () => ({
  impactAsync: vi.fn(),
  ImpactFeedbackStyle: { Medium: 'medium', Light: 'light' },
}));
vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const Pressable = ({
    children,
    testID,
    onPress,
    disabled,
  }: {
    children?: React.ReactNode;
    testID?: string;
    onPress?: () => void;
    disabled?: boolean;
  }) => React.createElement('button', { 'data-testid': testID, onClick: onPress, disabled }, children);
  const ScrollView = ({ children, testID }: { children?: React.ReactNode; testID?: string }) =>
    React.createElement('div', { 'data-testid': testID }, children);
  return { ...actual, Pressable, ScrollView };
});

import { AskUserQuestionCard } from '../AskUserQuestionCard';

const singleSelectRequest: ControlRequest = {
  requestId: 'req-1',
  toolName: 'AskUserQuestion',
  toolUseId: 'tool-1',
  suggestions: [],
  input: {
    questions: [{ question: 'Which DB?', header: 'DB choice', options: [{ label: 'Postgres' }, { label: 'MySQL' }] }],
  },
};

const multiSelectRequest: ControlRequest = {
  requestId: 'req-2',
  toolName: 'AskUserQuestion',
  toolUseId: 'tool-2',
  suggestions: [],
  input: {
    questions: [
      { question: 'Pick colors', header: 'Colors', options: [{ label: 'Red' }, { label: 'Blue' }], multiSelect: true },
    ],
  },
};

describe('AskUserQuestionCard', () => {
  it('submits a single string answer for a single-select question', () => {
    const onRespond = vi.fn();
    const { getByTestId } = render(<AskUserQuestionCard request={singleSelectRequest} onRespond={onRespond} />);

    fireEvent.click(getByTestId('ask-user-question-card-option-0'));
    fireEvent.click(getByTestId('ask-user-question-card-submit'));

    expect(onRespond).toHaveBeenCalledTimes(1);
    expect(onRespond).toHaveBeenCalledWith(
      'allow',
      undefined,
      {
        questions: singleSelectRequest.input.questions,
        answers: { 'Which DB?': 'Postgres' },
      },
      undefined,
      undefined,
      undefined,
      {
        'Which DB?': { options: ['Postgres'] },
      },
    );
  });

  it('submits an array answer for a multiSelect question', () => {
    const onRespond = vi.fn();
    const { getByTestId } = render(<AskUserQuestionCard request={multiSelectRequest} onRespond={onRespond} />);

    fireEvent.click(getByTestId('ask-user-question-card-option-0'));
    fireEvent.click(getByTestId('ask-user-question-card-option-1'));
    fireEvent.click(getByTestId('ask-user-question-card-submit'));

    expect(onRespond).toHaveBeenCalledTimes(1);
    expect(onRespond).toHaveBeenCalledWith(
      'allow',
      undefined,
      {
        questions: multiSelectRequest.input.questions,
        answers: { 'Pick colors': ['Red', 'Blue'] },
      },
      undefined,
      undefined,
      undefined,
      {
        'Pick colors': { options: ['Red', 'Blue'] },
      },
    );
  });

  it('replaces a single-select choice instead of accumulating it when a second option is pressed', () => {
    const onRespond = vi.fn();
    const { getByTestId } = render(<AskUserQuestionCard request={singleSelectRequest} onRespond={onRespond} />);

    fireEvent.click(getByTestId('ask-user-question-card-option-0'));
    fireEvent.click(getByTestId('ask-user-question-card-option-1'));
    fireEvent.click(getByTestId('ask-user-question-card-submit'));

    expect(onRespond).toHaveBeenCalledWith(
      'allow',
      undefined,
      {
        questions: singleSelectRequest.input.questions,
        answers: { 'Which DB?': 'MySQL' },
      },
      undefined,
      undefined,
      undefined,
      {
        'Which DB?': { options: ['MySQL'] },
      },
    );
  });

  it('preserves typed Other text and selection order in the Claude input', () => {
    const onRespond = vi.fn();
    const { getByTestId } = render(<AskUserQuestionCard request={multiSelectRequest} onRespond={onRespond} />);
    const other = ' Red, with a matte finish ';
    fireEvent.click(getByTestId('ask-user-question-card-option-2'));
    fireEvent.change(getByTestId('ask-user-question-card-other-input'), { target: { value: other } });
    fireEvent.click(getByTestId('ask-user-question-card-option-1'));
    fireEvent.click(getByTestId('ask-user-question-card-submit'));
    expect(onRespond).toHaveBeenCalledWith(
      'allow',
      undefined,
      {
        ...multiSelectRequest.input,
        answers: { 'Pick colors': [other, 'Blue'] },
      },
      undefined,
      undefined,
      undefined,
      {
        'Pick colors': { options: ['Blue'], other, otherIndex: 0 },
      },
    );
  });

  it('calls onRespond with deny and no other args when Skip is pressed', () => {
    const onRespond = vi.fn();
    const { getByTestId } = render(<AskUserQuestionCard request={singleSelectRequest} onRespond={onRespond} />);

    fireEvent.click(getByTestId('ask-user-question-card-skip'));

    expect(onRespond).toHaveBeenCalledTimes(1);
    expect(onRespond).toHaveBeenCalledWith('deny');
  });
});
