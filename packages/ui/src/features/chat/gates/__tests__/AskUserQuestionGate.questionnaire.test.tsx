/**
 * What the Questionnaire rebuild adds to the question gate (#472): the
 * per-question Skip beside the whole-request one, no note field (notes go in
 * "Other"), and the kit's keyboard model.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { ReplyFn } from '../gate-types';
import { AskUserQuestionGate } from '../AskUserQuestionGate';

function entry(questions: unknown[]): ChatPermissionEntry {
  return {
    requestId: 'r1',
    askedAt: 1,
    request: { requestId: 'r1', toolName: 'AskUserQuestion', toolUseId: 'tu1', suggestions: [], input: { questions } },
    options: [],
  };
}

const TWO = [
  { question: 'Q1', options: [{ label: 'a1' }, { label: 'a2' }] },
  { question: 'Q2', options: [{ label: 'b1' }, { label: 'b2' }] },
];
const ONE = [{ question: 'Pick a format', options: [{ label: 'MP4' }, { label: 'GIF' }] }];

describe('AskUserQuestionGate on Questionnaire', () => {
  it('offers the per-question Skip only when there are several questions, beside Skip all', () => {
    const { unmount } = render(<AskUserQuestionGate entry={entry(ONE)} reply={vi.fn<ReplyFn>()} />);
    expect(screen.getByTestId('chat-question-skip')).toHaveTextContent('Skip');
    expect(screen.queryByTestId('chat-question-skip-one')).toBeNull();
    unmount();
    render(<AskUserQuestionGate entry={entry(TWO)} reply={vi.fn<ReplyFn>()} />);
    expect(screen.getByTestId('chat-question-skip')).toHaveTextContent('Skip all');
    expect(screen.getByTestId('chat-question-skip-one')).toBeVisible();
  });

  it('a question skipped on its own is left out of the answers; the others are sent', async () => {
    const reply = vi.fn<ReplyFn>();
    render(<AskUserQuestionGate entry={entry(TWO)} reply={reply} />);
    fireEvent.click(screen.getByTestId('chat-question-skip-one'));
    expect(screen.getByTestId('chat-question-option-1-b1')).toBeVisible();
    fireEvent.click(screen.getByTestId('chat-question-option-1-b2'));
    fireEvent.click(screen.getByTestId('chat-question-submit'));
    expect(reply).toHaveBeenCalledTimes(1);
    const response = reply.mock.calls[0]![0];
    expect(response.behavior).toBe('allow');
    expect((response.updatedInput as { answers: unknown }).answers).toEqual({ Q2: 'b2' });
    expect(response.questionAnswers).toEqual({ Q2: { options: ['b2'] } });
  });

  it('answers twin Codex questions (same text, distinct ids) under their own ids, a skipped twin under none', () => {
    const twins = [
      { id: 'deploy_env', question: 'Which environment?', options: [{ label: 'Staging' }, { label: 'Prod' }] },
      { id: 'test_env', question: 'Which environment?', options: [{ label: 'Staging' }, { label: 'Prod' }] },
    ];
    const reply = vi.fn<ReplyFn>();
    render(<AskUserQuestionGate entry={entry(twins)} reply={reply} />);
    fireEvent.click(screen.getByTestId('chat-question-skip-one'));
    fireEvent.click(screen.getByTestId('chat-question-option-1-Prod'));
    fireEvent.click(screen.getByTestId('chat-question-submit'));
    const response = reply.mock.calls[0]![0];
    expect((response.updatedInput as { answers: unknown }).answers).toEqual({ test_env: 'Prod' });
    expect(response.questionAnswers).toEqual({ test_env: { options: ['Prod'] } });
  });

  it('skipping every question one by one skips the whole request', async () => {
    const reply = vi.fn<ReplyFn>();
    render(<AskUserQuestionGate entry={entry(TWO)} reply={reply} />);
    fireEvent.click(screen.getByTestId('chat-question-skip-one'));
    fireEvent.click(screen.getByTestId('chat-question-skip-one'));
    await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(1));
    expect(reply.mock.calls[0]![0]).toEqual({
      requestId: 'r1',
      toolUseId: 'tu1',
      toolName: 'AskUserQuestion',
      behavior: 'deny',
    });
  });

  it('has no note field, and sends no note: a note is written in "Other"', () => {
    const reply = vi.fn<ReplyFn>();
    render(<AskUserQuestionGate entry={entry(ONE)} reply={reply} />);
    expect(screen.queryByTestId('chat-question-notes-input-0')).toBeNull();
    expect(screen.queryByRole('textbox', { name: /note/i })).toBeNull();
    expect(screen.getAllByRole('textbox')).toEqual([screen.getByTestId('chat-question-other-input-0')]);
    fireEvent.change(screen.getByTestId('chat-question-other-input-0'), { target: { value: 'GIF, and loop it' } });
    fireEvent.click(screen.getByTestId('chat-question-submit'));
    const response = reply.mock.calls[0]![0];
    expect(response.updatedInput).toEqual({ questions: ONE, answers: { 'Pick a format': 'GIF, and loop it' } });
    expect(response.questionAnswers).toEqual({ 'Pick a format': { options: [], other: 'GIF, and loop it' } });
  });

  it('a number key picks the option with that shortcut', () => {
    render(<AskUserQuestionGate entry={entry(ONE)} reply={vi.fn<ReplyFn>()} />);
    const mp4 = screen.getByRole('radio', { name: /MP4/ });
    mp4.focus();
    fireEvent.keyDown(mp4, { key: '2' });
    expect(screen.getByRole('radio', { name: /GIF/ })).toBeChecked();
    expect(screen.getByTestId('chat-question-option-0-GIF')).toHaveAttribute('data-shortcut', '2');
  });
});
