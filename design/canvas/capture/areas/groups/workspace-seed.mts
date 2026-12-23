import { sendMessage, waitForIdle } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import {
  createCaptureChat,
  openSession,
  openWorkspaceFiles,
  parkPointer,
  renameChat,
  seedWorkbench,
  WORKSPACE_FILES,
} from '../../seed.mts';
import type { CaptureContext } from '../../types.mts';

export const TAB_FILES = ['use-quota.ts', 'CLAUDE.md', 'quota.rs', 'UsageCapsule.tsx'];

const NOTES = `# Quota windows

Every provider reports **two** windows.

| Window | Resets | Shown as |
| --- | --- | --- |
| Session | every 5 hours | \`5-hour\` |
| Weekly | Monday 09:00 | \`Weekly\` |

- [x] Read the reset time from the provider
- [ ] Warn at 80 %

\`\`\`ts
export const useQuota = () => ({ percent: 42 });
\`\`\`
`;

export const VIEWER_FILES: Record<string, string> = {
  ...WORKSPACE_FILES,
  'docs/quota.md': NOTES,
  'usage.csv': 'provider,window,percent,resets\nClaude,session,42,3h\nClaude,weekly,61,2d 4h\nCodex,session,18,4h\n',
  'logo.svg':
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><rect width="240" height="160" rx="24" fill="#0b6fdc"/><circle cx="120" cy="80" r="44" fill="#fff"/></svg>\n',
};

/** A session whose reply is done, in atlas-web, with its tab kept. */
export async function talkedSession(ctx: CaptureContext, prompt: string, title: string): Promise<string> {
  const { page } = ctx;
  const { atlas, chats } = await seedWorkbench(page, WORKSPACE_FILES);
  const id = await createCaptureChat(page, atlas, title, 'acceptEdits');
  await sendMessage(page, prompt);
  await waitForIdle(page, 60_000);
  await renameChat(page, id, title);
  await openSession(page, id);
  ctx.vars['chat'] = id;
  ctx.vars['other'] = chats[3]!;
  await parkPointer(page);
  return id;
}

/** One file open with the docked tree. */
export async function fileBesideTree(page: CaptureContext['page'], file: string): Promise<void> {
  await openWorkspaceFiles(page, [file]);
  await parkPointer(page);
}
