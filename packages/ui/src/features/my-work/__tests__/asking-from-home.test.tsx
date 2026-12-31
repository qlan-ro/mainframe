/** A message from Home that mentions a bot without a project: the bot answers in Home. */
// First, so the modules below load with the mocks it sets.
import { fake, openHome, rig, send } from './coordinator-mentions-harness';
import { screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { pressKey, typeInto } from '../../chat/composer/__tests__/composer-field-driver';
import { BotMentionProvider } from '../../chat/composer/bot-mentions';
import { BotExchangesProvider } from '../../chat/messages/BotExchanges';

const FINCH = { id: 'finch', name: 'Finch', shared: false, face: 'dash' } as const;
const ANSWER = { id: 'a1', messageId: undefined, node: <p>Finch says yes</p> };

async function mentionFinch() {
  const ask = vi.fn(async (_id: string, _question: string) => {});
  const field = await openHome((home) => (
    <BotMentionProvider bots={[FINCH]} scope={{ workerId: 'local', projectId: 'none' }} onConsult={ask} takesContent>
      <BotExchangesProvider value={{ exchanges: [ANSWER], tail: null }}>{home}</BotExchangesProvider>
    </BotMentionProvider>
  ));
  typeInto(field, '@Fin');
  await screen.findByTestId('composer-bot-item-finch');
  pressKey(field, 'Enter');
  await waitFor(() => expect(screen.queryByTestId('composer-bot-item-finch')).toBeNull());
  return { ask, field };
}

it('asks the bot itself, and no coordinator', async () => {
  const { ask, field } = await mentionFinch();
  expect(screen.getByText('Finch says yes')).toBeInTheDocument();
  typeInto(field, 'Is it plain?');
  send();
  await waitFor(() => expect(ask).toHaveBeenCalledOnce());
  expect(ask.mock.calls[0]!.slice(0, 2)).toEqual(['finch', 'Is it plain?']);
  expect(rig.acpClient.promptCalls).toEqual([]);
  expect(fake.open).not.toHaveBeenCalled();
});

it('wants a question for the bot, though a coordinator takes only a file', async () => {
  const { ask } = await mentionFinch();
  send();
  expect(await screen.findByRole('alert')).toHaveTextContent('Add a question for the bot.');
  expect(ask).not.toHaveBeenCalled();
});
