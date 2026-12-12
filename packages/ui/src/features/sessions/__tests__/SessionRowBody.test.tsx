// @vitest-environment jsdom
/** The one-line row: project letter, title, then exactly one trailing value. */
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('@/features/session-tabs/use-tab-hint-index', () => ({ useTabHintIndex: () => null }));

import type { SessionCustom } from '../view-model/chat-to-thread-custom';
import { RowBody } from '../SessionRowBody';
import { rowItem } from './session-rows-fixture';

interface Row {
  custom?: Partial<SessionCustom>;
  unread?: boolean;
  projectName?: string;
  letter?: string;
  status?: string;
  value?: string;
  /** What assistive tech hears between the title and the trailing value. */
  says: string;
}

it.each<[string, Row]>([
  ['idle, with the time', { says: 'mainframe-ui' }],
  [
    'running, with a spinner for the time',
    { custom: { displayStatus: 'working' }, status: 'running', value: 'Running', says: 'mainframe-ui' },
  ],
  [
    'waiting, which outranks a running turn',
    {
      custom: { displayStatus: 'working', delegatedWaiting: true },
      status: 'needs-you',
      value: 'needs you',
      says: 'mainframe-ui',
    },
  ],
  [
    'waiting on a permission',
    { custom: { hasPending: true }, status: 'needs-you', value: 'needs you', says: 'mainframe-ui' },
  ],
  ['without a project, whatever name it was handed', { custom: { noProject: true }, letter: '–', says: 'No project' }],
  ['of a project not known yet', { projectName: undefined, letter: '–', says: 'No project' }],
  [
    'unread, with its folder and transcript gone',
    {
      custom: { worktreeMissing: true, transcriptMissing: true },
      unread: true,
      says: 'mainframe-ui, unread, worktree missing, transcript missing',
    },
  ],
])('draws a row %s', (_row, { custom, unread = false, letter = 'M', status = 'idle', value = '31m', says, ...row }) => {
  const item = rowItem('Fix the login race', { updatedAt: Date.now() - 31 * 60_000, ...custom });
  const projectName = 'projectName' in row ? row.projectName : 'mainframe-ui';
  render(
    <button type="button">
      <RowBody item={item} unread={unread} projectName={projectName} renameSlot={null} actionsSlot={null} />
    </button>,
  );
  const tile = screen.getByTestId('sessions-row-project-tile');
  expect(screen.getByRole('button').firstElementChild).toBe(tile);
  expect(tile).toHaveTextContent(letter);
  expect(screen.getByTestId('sessions-row-title').dataset.unread).toBe(unread ? 'true' : undefined);

  const trailing = screen.getByTestId('sessions-row-status');
  expect(trailing).toHaveAttribute('data-status', status);
  expect(trailing.textContent).toBe(value);
  expect(trailing.querySelectorAll('svg')).toHaveLength(status === 'running' ? 1 : 0);
  expect(screen.getByRole('button').textContent).toBe(`${letter}Fix the login race, ${says},${value}`);
});
