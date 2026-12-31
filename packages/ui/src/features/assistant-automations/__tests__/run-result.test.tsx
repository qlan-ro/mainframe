/** A run's result in an assistant's chat opens a turn under the automation's name. */
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { BotLookProvider } from '@/features/chat/messages/bot/bot-look';
import {
  assistant,
  plainList,
  prompt,
  stamps,
  text,
  TurnFixture,
} from '@/features/chat/messages/turn/__tests__/fixtures';

const at = (message: ThreadMessage) => ({ ...message, createdAt: new Date('2027-01-04T09:03:00') }) as ThreadMessage;

it.each([
  ['completed', 'ran', 'Check the open PRs'],
  ['failed', 'failed', 'Check the open PRs: failed'],
])('opens the turn of a %s run with its name', (status, verb, line) => {
  const result =
    `<mainframe-task-result task="report_run_r1" chat="c" status="${status}">` +
    `Your automation "Check the open PRs" ${verb}. Tell the user about it.\n\nRaw words</mainframe-task-result>`;
  const messages = [
    at(prompt(result, 'q')),
    at(
      assistant([text('Nothing new since last Monday.')], 'a', {
        stamps: stamps('q', ['answer'], { facts: { end: 'finished' } }),
      }),
    ),
  ];
  render(
    <TooltipProvider>
      <BotLookProvider chatId="c" name="Juno">
        <TurnFixture rootId="c" messages={messages} scroll={plainList()} />
      </BotLookProvider>
    </TooltipProvider>,
  );
  expect(screen.getByText(line)).toBeVisible();
  expect(screen.getByText('Nothing new since last Monday.')).toBeVisible();
  expect(screen.queryByText(/Raw words|Tell the user/)).toBeNull();
});
