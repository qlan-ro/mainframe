/** The slot above the composer: which card it shows for the request in front, and what it tells that card. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { asker, click, gate, show, slot } from './gate-fixture';

const QUESTION = { questions: [{ question: 'Pick', options: [{ label: 'A' }] }] };
const REVIEWER = asker('reviewer', 'Review the diff');
const cards = () =>
  screen.queryAllByTestId(/^chat-(permission|question|plan)-gate$/).map((card) => card.dataset.testid);

it.each([
  ['Bash', {}, undefined, 'chat-permission-gate', 'Permission required · reviewer · 2 more waiting'],
  // Without the daemon's own request there is no input to fill the rich cards (spec decision 27).
  ['AskUserQuestion', QUESTION, true, 'chat-permission-gate', 'Permission required · reviewer · 2 more waiting'],
  ['ExitPlanMode', { plan: 'x' }, true, 'chat-permission-gate', 'Permission required · reviewer · 2 more waiting'],
  ['ExitPlanMode', { plan: 'x' }, undefined, 'chat-plan-gate', 'Plan · reviewer · Review the diff · 2 more waiting'],
  ['AskUserQuestion', QUESTION, undefined, 'chat-question-gate', 'reviewer · Review the diff · 2 more waiting'],
])('%s %j (synthesized: %s) shows %s, saying who asks', (toolName, input, synthesizedRequest, card, who) => {
  show(gate(input, { toolName, synthesizedRequest, from: REVIEWER }), 2);

  expect(cards()).toEqual([card]);
  expect(slot()).toContainElement(screen.getByTestId(card));
  expect(slot()).toContainElement(screen.getByText(who));
  // An Activity row that needs you finds the request by this.
  expect(slot()).toHaveAttribute('data-chat-gate');
});

it('follows the queue: an answered gate leaves nothing behind, and one that comes back shows again', () => {
  const plan = gate({ plan: '1. step' }, { toolName: 'ExitPlanMode' });
  const { next } = show(plan);
  expect(slot()).toHaveClass('max-h-[45vh]');
  click('chat-plan-approve');

  next(gate(QUESTION, { toolName: 'AskUserQuestion' }));
  expect(cards()).toEqual(['chat-question-gate']);
  // A question may take all the room the footer allows, and fades where it is cut.
  expect(slot()).toHaveAttribute('data-gate-kind', 'question');
  expect(slot().className).not.toContain('max-h-');
  expect(slot()).toHaveClass('min-h-[min(6rem,45vh)]', 'shrink-[100]', 'overflow-y-auto');
  expect(slot()).toHaveClass('scroll-fade-y', '[--scroll-fade-reveal:1rem]', '[--scroll-fade-size:2.5rem]');
  next(undefined);
  expect(screen.getByTestId('chat-thread')).toBeEmptyDOMElement();
  next(plan);
  expect(cards()).toEqual(['chat-plan-gate']);
});

describe('on a phone', () => {
  beforeEach(() => void (document.documentElement.dataset.transcriptDensity = 'touch'));
  afterEach(() => void delete document.documentElement.dataset.transcriptDensity);

  const pull = (target: HTMLElement, by: number) => {
    const at = (clientY: number) => ({ touches: [{ clientY }], changedTouches: [{ clientY }] });
    fireEvent.touchStart(target, at(100));
    fireEvent.touchMove(target, at(100 + by));
    fireEvent.touchEnd(target, { touches: [], changedTouches: [{ clientY: 100 + by }] });
  };

  it.each([
    { name: 'a tap on the handle', put: () => click('chat-gate-fold') },
    { name: 'a pull on its head', put: () => pull(screen.getByTestId('chat-question-text'), 60) },
  ])('$name puts a question away, and a tap on its line brings it back with what was picked and typed', ({ put }) => {
    show(gate(QUESTION, { toolName: 'AskUserQuestion' }));
    fireEvent.click(screen.getByRole('radio', { name: 'A' }));
    fireEvent.change(screen.getByLabelText('Other answer'), { target: { value: 'after lunch' } });
    put();
    expect(screen.getByRole('radio', { name: 'A' }).closest('[inert]')).not.toBeNull();

    click('chat-gate-unfold');
    const option = screen.getByRole('radio', { name: 'A' });
    expect(option.closest('[inert]')).toBeNull();
    expect(screen.getByLabelText('Other answer')).toHaveValue('after lunch');
  });

  it.each([
    ['AskUserQuestion', QUESTION, 'Show the question again: Pick'],
    [
      'ExitPlanMode',
      { plan: '# Move the cart\n\n1. step' },
      'Show the request again: Plan · ready to implement. Move the cart',
    ],
    ['Bash', { command: 'ls' }, 'Show the request again: Permission required · Bash. Run a command'],
  ])('names what waits in the line of a %s request, and keeps the focus on the card', (toolName, input, name) => {
    show(gate(input, { toolName }));
    click('chat-gate-fold');
    expect(screen.getByRole('button', { name })).toHaveFocus();
    click('chat-gate-unfold');
    expect(screen.getByRole('button', { name: 'Put the request away to read the chat' })).toHaveFocus();
  });

  it('stays open after a short pull or a pull on its answers, and opens the next request whole', () => {
    const { next } = show(gate(QUESTION, { toolName: 'AskUserQuestion' }));
    pull(screen.getByTestId('chat-gate-fold'), 12);
    pull(screen.getByRole('radio', { name: 'A' }), 80);
    expect(screen.queryByTestId('chat-gate-unfold')).toBeNull();

    click('chat-gate-fold');
    next(gate({ plan: '1. step' }, { toolName: 'ExitPlanMode', id: 'r2' }));
    expect(screen.queryByTestId('chat-gate-unfold')).toBeNull();
  });
});

it('has no handle on the desktop', () => {
  show(gate(QUESTION, { toolName: 'AskUserQuestion' }));
  expect(screen.queryByTestId('chat-gate-fold')).toBeNull();
});
