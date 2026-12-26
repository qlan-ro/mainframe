import { LOCAL, mount, openDraft, switchTo } from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDirectory } from '@/features/projects/bot-listings';
import { ComposerAddMenu } from '../../composer/attachments/ComposerAddMenu';

afterEach(() => {
  cleanup();
  setActiveDaemon(LOCAL);
  useDirectory.setState({ entries: new Map() });
});

it('withdraws the Mac file action from an open menu when the chat is identified as shared', async () => {
  setActiveDaemon({ ...LOCAL, kind: 'remote', id: 'studio', label: 'Studio' });
  mount(<ComposerAddMenu textareaRef={{ current: null }} />);
  await openDraft();
  await switchTo('review');
  fireEvent.pointerDown(screen.getByTestId('composer-add-menu'), { button: 0 });
  expect(await screen.findByTestId('composer-reference-file')).toBeVisible();
  const data = { bots: [{ chatId: 'review', shared: true }] } as unknown as BotDirectory;
  act(() => useDirectory.setState({ entries: new Map([['p1', { loading: false, data }]]) }));
  expect(screen.queryByTestId('composer-reference-file')).toBeNull();
  expect(screen.getByTestId('composer-add-attachment')).toBeVisible();
});
