import { flush, mount, openDraft, prompts, text, type } from './sessions-runtime-fixture';
import { expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { comment, Editor, project } from './draft-workspace';
import { Composer } from '@/features/chat/composer/Composer';
import { BotMentionProvider } from '@/features/chat/composer/bot-mentions';
import { setAside } from '@/features/chat/outbox/aside';
import { findField, typeInto } from '@/features/chat/composer/__tests__/composer-field-driver';

vi.mock('@/lib/api/files', () => ({ searchFiles: async () => [], getSessionFiles: async () => [] }));

it('consults a bot while an unfinished comment stays in its editor', async () => {
  const consult = vi.fn(async () => {});
  project();
  mount(
    <BotMentionProvider
      scope={{ workerId: 'local', projectId: 'p1' }}
      bots={[{ id: 'bird', name: 'Finch', shared: false, face: 'dash' }]}
      onConsult={consult}
    >
      <Editor />
      <Composer />
    </BotMentionProvider>,
  );
  await openDraft();
  comment('only for me');
  const field = await findField();
  act(() => field.focus());
  typeInto(field, '@Finch');
  fireEvent.click(await screen.findByTestId('composer-bot-item-bird'));
  typeInto(field, 'What is missing?');
  fireEvent.click(screen.getByTestId('chat-composer-send'));
  await waitFor(() => expect(consult).toHaveBeenCalledExactlyOnceWith('bird', 'What is missing?'));
  expect(prompts()).toEqual([]);
  expect(screen.getByDisplayValue('only for me')).toBeVisible();
});

it('brings back what was set aside once the question to a bot is sent', async () => {
  project();
  mount(
    <BotMentionProvider
      scope={{ workerId: 'local', projectId: 'p1' }}
      bots={[{ id: 'bird', name: 'Finch', shared: false, face: 'dash' }]}
      onConsult={async () => {}}
    >
      <Composer />
    </BotMentionProvider>,
  );
  const draft = await openDraft();
  await type('The long answer');
  await flush();
  act(() => void setAside(draft));
  await flush();
  expect(text()).toBe('');
  const field = await findField();
  act(() => field.focus());
  typeInto(field, '@Finch');
  fireEvent.click(await screen.findByTestId('composer-bot-item-bird'));
  typeInto(field, 'What is missing?');
  fireEvent.click(screen.getByTestId('chat-composer-send'));
  await waitFor(() => expect(text()).toBe('The long answer'));
});
