/** A draft's config as the chat the toolbar binds to before the first send. */
import { expect, it } from 'vitest';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import { synthesizeDraftChat } from '../synthesize-draft-chat';

const CONFIG = {
  adapterId: 'claude',
  model: 'snapshotted-model',
  permissionMode: 'acceptEdits',
  planMode: true,
  effort: 'high',
  fast: true,
  ultracode: false,
  adaptiveThinking: true,
  temporary: true,
  worktreePath: '/wt/feat-a',
  branchName: 'feat-a',
} as const;

it.each<[string, DraftCfg, object]>([
  ['carries every field as chosen', { projectId: 'p1', ...CONFIG }, { projectId: 'p1', noProject: false, ...CONFIG }],
  [
    'leaves the unset permission mode to the provider default, and the rest empty',
    { projectId: null, adapterId: 'claude' },
    {
      projectId: '',
      noProject: true,
      temporary: false,
      model: undefined,
      permissionMode: undefined,
      planMode: false,
      effort: null,
      fast: null,
      ultracode: null,
      adaptiveThinking: null,
      worktreePath: undefined,
      branchName: undefined,
    },
  ],
  [
    'turns the plan permission mode into plan mode over Interactive',
    { projectId: 'p1', adapterId: 'claude', permissionMode: 'plan' },
    { permissionMode: 'default', planMode: true },
  ],
])('%s', (_case, draft, expected) => {
  expect(synthesizeDraftChat('__LOCALID_x', draft)).toMatchObject({
    id: '__LOCALID_x',
    adapterId: 'claude',
    ...expected,
  });
});
