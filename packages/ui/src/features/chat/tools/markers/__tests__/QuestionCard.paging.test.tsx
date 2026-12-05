/**
 * The frozen record of a call with several questions pages through them as the
 * live card does (PR #1083): one question at a time, the "N of M" counter, Back
 * and Next, and the arrow keys while the pager has focus.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { QuestionCard } from '../QuestionCard';

const questions = [
  { question: 'Format?', header: 'Export', options: [{ label: 'MP4' }, { label: 'GIF' }] },
  { question: 'Tags?', multiSelect: true, options: [{ label: 'a' }, { label: 'b' }] },
  { question: 'Ship?', options: [{ label: 'Yes' }, { label: 'No' }] },
];
const call = (result: unknown) =>
  ({
    type: 'tool-call',
    toolCallId: 'toolu_1',
    toolName: 'AskUserQuestion',
    args: { questions },
    result,
    status: { type: 'complete' },
    providerMetadata: { mainframe: { acpStatus: 'completed' } },
  }) as unknown as ToolPart;
// Format answered, Tags left out, Ship answered.
const ANSWERS = [
  { question: 'Format?', answer: ['GIF'], choices: ['GIF'] },
  { question: 'Ship?', answer: ['No'], choices: ['No'] },
];
const shown = () => screen.getAllByTestId('chat-ask-question').filter((page) => !page.hidden);
const progress = () => screen.getByTestId('chat-ask-progress').textContent;
const back = () => screen.getByRole('button', { name: 'Back to the previous question' });
const next = () => screen.getByRole('button', { name: 'Next question' });

it('shows one question at a time with the "N of M" counter, and pages with Back and Next', () => {
  render(<QuestionCard part={call({ content: '', askUserQuestion: ANSWERS })} />);
  expect(shown()).toHaveLength(1);
  expect(shown()[0]).toHaveTextContent('Format?');
  expect(progress()).toBe('Question 1 of 3');
  expect(screen.getByRole('radio', { name: 'GIF' })).toBeChecked();
  expect(screen.queryByText('Tags?')).not.toBeVisible();
  expect(back()).toHaveAttribute('aria-disabled', 'true');

  fireEvent.click(next());
  expect(shown()[0]).toHaveTextContent('Tags?');
  expect(shown()[0]).toHaveTextContent('Not answered');
  expect(progress()).toBe('Question 2 of 3');
  expect(screen.getByText('Format?')).not.toBeVisible();

  fireEvent.click(next());
  expect(shown()[0]).toHaveTextContent('Ship?');
  expect(screen.getByRole('radio', { name: 'No' })).toBeChecked();
  expect(next()).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(next());
  expect(progress()).toBe('Question 3 of 3');

  fireEvent.click(back());
  expect(progress()).toBe('Question 2 of 3');
});

it('pages with the arrow keys while the pager has focus, and stops at either end', () => {
  render(<QuestionCard part={call({ content: '', askUserQuestion: ANSWERS })} />);
  next().focus();
  fireEvent.keyDown(next(), { key: 'ArrowRight' });
  expect(progress()).toBe('Question 2 of 3');
  fireEvent.keyDown(next(), { key: 'ArrowRight' });
  fireEvent.keyDown(next(), { key: 'ArrowRight' });
  expect(progress()).toBe('Question 3 of 3');
  // The end button stays focusable (aria-disabled, not disabled), so focus keeps its place.
  expect(next()).not.toBeDisabled();
  expect(document.activeElement).toBe(next());
  fireEvent.keyDown(next(), { key: 'ArrowLeft' });
  fireEvent.keyDown(next(), { key: 'ArrowLeft' });
  fireEvent.keyDown(next(), { key: 'ArrowLeft' });
  expect(progress()).toBe('Question 1 of 3');
});

it('keeps the hidden questions out of reach: hidden and inert, every control disabled', () => {
  render(<QuestionCard part={call({ content: '', askUserQuestion: ANSWERS })} />);
  const pages = screen.getAllByTestId('chat-ask-question');
  expect(pages.map((page) => [page.hidden, page.hasAttribute('inert')])).toEqual([
    [false, false],
    [true, true],
    [true, true],
  ]);
  screen
    .getByTestId('chat-ask-card')
    .querySelectorAll('input')
    .forEach((input) => expect(input).toBeDisabled());
  expect(screen.getByTestId('chat-ask-card')).toHaveAccessibleName('Answered: Format? · Tags? · Ship?');
});

it('rebuilt from history, shows an old note on the page of the question it belongs to', () => {
  // A record saved before the note field was removed: the daemon's saved answers carry `notes`.
  const askUserQuestion = [
    { question: 'Format?', answer: ['GIF'], choices: ['GIF'] },
    { question: 'Tags?', answer: ['b'], choices: ['b'], notes: 'b only, for now' },
  ];
  const reply = 'The user answered: "Format?"="GIF", "Tags?"="b" notes: b only, for now. Read the answers carefully.';
  render(<QuestionCard part={call({ content: reply, askUserQuestion })} />);
  expect(screen.getByTestId('chat-ask-answer-notes')).not.toBeVisible();
  fireEvent.click(next());
  expect(screen.getByTestId('chat-ask-answer-notes')).toBeVisible();
  expect(screen.getByTestId('chat-ask-answer-notes')).toHaveTextContent('Note: “b only, for now”');
  fireEvent.click(next());
  expect(shown()[0]).toHaveTextContent('Not answered');
});

it('rebuilt from the reply text alone, pages the same way', () => {
  const reply = 'The user answered: "Format?"="MP4", "Ship?"="Yes". Read the answers carefully.';
  render(<QuestionCard part={call(reply)} />);
  expect(screen.getByRole('radio', { name: 'MP4' })).toBeChecked();
  fireEvent.click(next());
  expect(shown()[0]).toHaveTextContent('Not answered');
  fireEvent.click(next());
  expect(screen.getByRole('radio', { name: 'Yes' })).toBeChecked();
});
