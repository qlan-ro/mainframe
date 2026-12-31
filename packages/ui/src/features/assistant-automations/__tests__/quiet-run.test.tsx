/** Runs in an assistant's chat: one with news opens a turn under its name, one without is a line of its own. */
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { BotExchangesProvider } from '@/features/chat/messages/BotExchanges';
import { BotLookProvider } from '@/features/chat/messages/bot/bot-look';
import {
  assistant,
  plainList,
  prompt,
  stamps,
  text,
  TurnFixture,
} from '@/features/chat/messages/turn/__tests__/fixtures';
import { quietRunEntries } from '../QuietRun';

vi.useFakeTimers({ now: new Date('2027-01-06T12:00:00'), toFake: ['Date'] });

const at = (message: ThreadMessage, when: string) => ({ ...message, createdAt: new Date(when) }) as ThreadMessage;
const turn = (words: string, id: string, when: string, asked = words) => [
  at(prompt(asked, `q-${id}`), when),
  at(assistant([text(words)], id, { stamps: stamps(`q-${id}`, ['answer'], { facts: { end: 'finished' } }) }), when),
];
const quiet = (runId: string, when: string) => ({
  runId,
  automationId: 'auto',
  name: 'Check the open PRs',
  at: new Date(when).getTime(),
});

function show(messages: ThreadMessage[], runs: ReturnType<typeof quiet>[] = []) {
  const { container } = render(
    <TooltipProvider>
      <BotLookProvider chatId="c" name="Juno">
        <BotExchangesProvider value={{ exchanges: quietRunEntries(runs) }}>
          <TurnFixture rootId={`quiet-${messages.length}`} messages={messages} scroll={plainList()} />
        </BotExchangesProvider>
      </BotLookProvider>
    </TooltipProvider>,
  );
  return container.textContent!;
}

it('puts a run without news between the turns it ran between, with its time', () => {
  const words = show(
    [...turn('Set up.', 'a', '2027-01-04T10:12:00'), ...turn('Thanks to you.', 'b', '2027-01-06T11:00:00')],
    [quiet('r1', '2027-01-05T09:03:00'), quiet('r2', '2027-01-06T11:30:00')],
  );
  const order = ['Set up.', 'Yesterday, 9:03', 'Check the open PRs: nothing new', 'Thanks to you.', '11:30'];
  const places = order.map((part) => words.indexOf(part));
  expect(places).not.toContain(-1);
  expect(places).toEqual([...places].sort((x, y) => x - y));
  expect(words.lastIndexOf('nothing new')).toBeGreaterThan(places[4]!);
  expect(screen.queryByText('Done, without an answer')).toBeNull();
});

it.each([
  ['completed', 'ran', 'Check the open PRs'],
  ['failed', 'failed', 'Check the open PRs: failed'],
])('opens the turn of a %s run with its name', (status, verb, line) => {
  const result =
    `<mainframe-task-result task="report_run_r1" chat="c" status="${status}">` +
    `Your automation "Check the open PRs" ${verb}. Tell the user what matters in it.\n\nRaw words</mainframe-task-result>`;
  show(turn('Three PRs are open.', 'a', '2027-01-04T09:03:00', result));
  expect(screen.getByText(line)).toBeVisible();
  expect(screen.getByText('Three PRs are open.')).toBeVisible();
  expect(screen.queryByText(/Raw words|Tell the user/)).toBeNull();
});
