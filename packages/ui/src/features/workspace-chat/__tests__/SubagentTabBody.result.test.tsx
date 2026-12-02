import { describe, it, expect, vi } from 'vitest';
import { screen, act } from '@testing-library/react';
import {
  ARGS,
  RECEIPT,
  REPORT,
  RESULT,
  STOP,
  ThreadMessage,
  bg,
  event,
  show,
  status,
  world,
} from './subagent-tab-body-fixture';

describe('text', () => {
  const launched = { args: { ...ARGS, run_in_background: true }, result: RECEIPT };

  it.each(['answered', 'pending', 'refused'] as const)(
    'shows a launch receipt while the list is %s',
    async (listing) => {
      world.listing = listing;
      await show(launched);
      expect(screen.getByTestId(RESULT)).toHaveTextContent('agentId: a1');
      expect(status()).toBeNull();
    },
  );

  it('shows a background agent’s summary below the receipt, with its source', async () => {
    world.tasks = [bg({ status: 'completed', summary: 'Two races.' })];
    await show(launched);
    const receipt = screen.getByTestId(RESULT);
    const report = screen.getByTestId(REPORT);
    expect(report).toHaveTextContent('Task summaryTwo races.');
    expect(receipt.compareDocumentPosition(report)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(status()).toBeNull();
  });

  it('hides the summary of a call that is not in the background by its argument', async () => {
    world.tasks = [bg({ status: 'completed', summary: 'Two races.' })];
    await show({ args: { ...ARGS, run_in_background: undefined }, result: RECEIPT });
    expect(screen.getByTestId(RESULT)).toHaveTextContent('agentId: a1');
    expect(screen.queryByTestId(REPORT)).toBeNull();
  });

  it('shows the summary alone for a call with no text of its own', async () => {
    world.tasks = [bg({ status: 'stopped', summary: 'Half of it.' })];
    await show({ args: ARGS });
    expect(screen.queryByTestId(RESULT)).toBeNull();
    expect(screen.getByTestId(REPORT)).toHaveTextContent('Half of it.');
  });

  const MARKED = '# Not a heading\n\n**not bold** <b>not HTML</b>\n  [no link](src/a.ts)';

  it.each([
    ['of an error', { args: ARGS, result: MARKED, isError: true }],
    ['of a launch', { args: { ...ARGS, run_in_background: true }, result: MARKED }],
  ])('shows as text, not as Markdown or HTML, the result %s', async (_, call) => {
    await show(call);
    const text = screen.getByTestId(RESULT).querySelector('p')!;
    expect(text.textContent).toBe(MARKED);
    expect(text.childElementCount).toBe(0);
    expect(text).toHaveClass('whitespace-pre-wrap');
  });

  it('shows an answer as the Markdown it is, and no HTML', async () => {
    await show({ args: { ...ARGS, run_in_background: undefined }, result: '**Bold** <b>tag</b>\n\n- one\n- two' });
    const result = screen.getByTestId(RESULT);
    expect(result.querySelector('strong')).toHaveTextContent('Bold');
    expect(result.querySelectorAll('li')).toHaveLength(2);
    expect(result.querySelector('b')).toBeNull();
  });

  it('shows a task’s summary as text too', async () => {
    world.tasks = [bg({ status: 'completed', summary: MARKED })];
    await show({ args: ARGS });
    expect(screen.getByTestId(REPORT).querySelector('p')!.textContent).toBe(MARKED);
  });

  it('hides Running and Stop once no list has come for 30 s, and keeps the text', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    world.tasks = [bg()];
    const view = await show(launched);
    world.listing = 'refused';
    await event(view);
    await act(async () => vi.advanceTimersByTimeAsync(29_000));
    expect(status()).toBe('running');
    expect(screen.getByTestId(STOP)).toBeVisible();
    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    expect(status()).toBeNull();
    expect(screen.queryByTestId(STOP)).toBeNull();
    expect(screen.getByTestId(RESULT)).toHaveTextContent('agentId: a1');
  });

  it('shows no section with nothing to show', async () => {
    world.tasks = [bg({ status: 'completed', summary: '' })];
    await show({ args: ARGS, result: '\n' });
    expect(screen.queryByTestId(RESULT)).toBeNull();
    expect(screen.queryByTestId(REPORT)).toBeNull();
    expect(screen.queryByText(/no result/i)).toBeNull();
  });

  it('says why an agent could not be launched', async () => {
    world.listing = 'refused';
    await show({ ...launched, result: 'No such agent type', isError: true });
    expect(status()).toBe('failed');
    expect(screen.getByTestId(RESULT)).toHaveTextContent('No such agent type');
  });

  it('shows each Codex agent’s final answer when the call has none', async () => {
    const source = (thread: string) => ({
      presentation: {
        turnId: JSON.stringify([thread, 't']),
        state: 'completed',
        phase: 'final_answer',
        parentToolUseId: 'call-1',
      },
    });
    const steps = {
      id: 'steps',
      role: 'assistant',
      content: ['Answer **a**.', 'Answer b.'].map((text) => ({ type: 'text', text })),
      metadata: { custom: { mainframe: { partSources: { 0: [source('a')], 1: [source('b')] } } } },
    } as unknown as ThreadMessage;
    await show({ args: ARGS, toolName: 'CollabAgent', messages: [steps] });
    expect(screen.getAllByTestId(REPORT).map((el) => el.textContent)).toEqual([
      'Final answerAnswer a.',
      'Final answerAnswer b.',
    ]);
    // The agent's own prose, by its source.
    expect(screen.getAllByTestId(REPORT)[0]!.querySelector('strong')).toHaveTextContent('a');
  });
});
