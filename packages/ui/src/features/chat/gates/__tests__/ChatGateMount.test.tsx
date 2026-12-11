/** The slot above the composer: which card it shows for the request in front, and what it tells that card. */
import { expect, it } from 'vitest';
import { screen } from '@testing-library/react';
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
