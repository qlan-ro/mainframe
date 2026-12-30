import { addBranch } from './groups/workspace-branch.mts';
import { addWorkspaceFlows } from './groups/workspace-flows.mts';
import { addStaticState } from '../static-states.mts';
import { openWorkspaceFiles } from '../seed.mts';
import type { CaptureArea } from '../types.mts';
import { groups as chats } from './groups/workspace-chats.mts';
import { groups as files } from './groups/workspace-files.mts';
import { groups as errors } from './groups/workspace-errors.mts';

const area: CaptureArea = {
  boards: [
    {
      file: 'Workspace-Chats',
      title: 'Workspace — chats beside the conversation',
      subtitle: 'Every secondary chat is a workspace tab (W9). The chat column holds one conversation.',
      width: 3100,
    },
    {
      file: 'Workspace-Agent',
      title: 'Workspace — agent tab',
      subtitle: 'A sub-agent or a delegated task: title, kind, status, Stop while live, brief, steps, result (W8).',
      width: 3100,
    },
    {
      file: 'Chat-SideChat',
      title: 'Workspace — side chat',
      subtitle:
        'The side chat is a workspace tab (W9). Closing the tab keeps it. Discard deletes it, with ten seconds to undo.',
      width: 3100,
    },
    {
      file: 'Workspace-Tabs',
      title: 'Workspace — tabs in the title bar',
      subtitle: 'Tabs and `+` stand over the workspace. Files is a side of the right column (W2, W3).',
      width: 2300,
    },
    {
      file: 'Workspace-Files',
      title: 'Workspace — files and editor',
      subtitle: 'A file, and the tree in the right column (W2, W3).',
      width: 3100,
    },
    {
      file: 'Workspace-Viewers',
      title: 'Workspace — file viewers',
      subtitle: 'What is not code opens in a viewer.',
      width: 2000,
    },
    {
      file: 'Workspace-Run',
      title: 'Workspace — empty, process and URL entry',
      subtitle: 'Terminals and previews are native views the capture has no source for.',
      width: 3100,
    },
    {
      file: 'Workspace-Review',
      title: 'Workspace — review changes',
      subtitle: 'The review of the session’s changes.',
      width: 1600,
    },
    {
      file: 'Workspace-ReviewError',
      title: 'Workspace — review could not load',
      subtitle: 'The error is muted rose (`fail`, S6).',
      width: 1600,
    },
  ],
  groups: [...chats, ...files, ...errors],
};

addStaticState(area, 'Workspace-Markdown', 'Markdown preview', async ({ page }) => {
  await openWorkspaceFiles(page, ['CLAUDE.md']);
  await page.getByTestId('markdown-preview').waitFor();
});

addWorkspaceFlows(area);
addBranch(area);
export default area;
