import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Todo } from '@/lib/api/todos';
import type { Link, WorkflowLabelSet } from '@/lib/api/todos-github';

const TODO: Todo = {
  id: 'todo-a',
  number: 285,
  project_id: 'proj-abc',
  title: 'Fix the login bug',
  body: 'Steps to reproduce the login failure...',
  status: 'open',
  type: 'bug',
  priority: 'medium',
  labels: ['bug', 'route:no-spec', 'gate:brief', 'ready-for-agent'],
  assignees: [],
  dependencies: [],
  order_index: 0,
  created_at: '2026-07-01T00:00:00.000Z',
  updated_at: '2026-07-01T00:00:00.000Z',
};

const LINK_FIXTURE: Link = {
  projectId: 'proj-abc',
  owner: 'qlan-ro',
  repo: 'mainframe',
  remoteName: 'origin',
  credentialLabel: 'github',
  lastSyncedAt: null,
};

// From the store, not a UI-local copy of the denylist.
const WORKFLOW_LABELS_FIXTURE: WorkflowLabelSet = {
  prefixes: ['route:', 'gate:'],
  labels: ['ready-for-agent'],
};

const publish = vi.fn();
const closeDialog = vi.fn();

let dialog: null | { kind: 'publish'; todo: Todo } | { kind: 'link' };
let link: Link | null;

vi.mock('../use-github-sync-store', () => ({
  useGitHubSyncStore: () => ({ dialog, link, workflowLabels: WORKFLOW_LABELS_FIXTURE, publish, closeDialog }),
}));

const { PublishTaskDialog } = await import('../PublishTaskDialog');

beforeEach(() => {
  vi.clearAllMocks();
  dialog = { kind: 'publish', todo: TODO };
  link = LINK_FIXTURE;
});

const dialogText = () => screen.getByTestId('tasks-github-publish-dialog').textContent;

describe('PublishTaskDialog', () => {
  it('renders nothing when the dialog is not a publish dialog', () => {
    dialog = { kind: 'link' };
    const { container } = render(<PublishTaskDialog />);
    expect(container.textContent).toBe('');
  });

  it('previews the target, payload and syncable labels, names the withheld ones, and publishes', async () => {
    render(<PublishTaskDialog />);
    for (const part of [
      'Publish task #285 to qlan-ro/mainframe?',
      'Fix the login bug',
      'Steps to reproduce the login failure...',
    ])
      expect(dialogText(), part).toContain(part);
    expect(dialogText()).toContain(
      "3 workflow labels stay local — route:no-spec, gate:brief, ready-for-agent. Mainframe's pipeline labels are never published and never accepted back from GitHub.",
    );
    // Scoped to the row: the sentence above names the withheld labels.
    const labelsRow = screen.getByTestId('tasks-github-publish-labels').textContent;
    expect(labelsRow).toContain('bug');
    for (const withheld of ['route:no-spec', 'gate:brief', 'ready-for-agent'])
      expect(labelsRow).not.toContain(withheld);

    const confirm = screen.getByTestId('tasks-github-publish-confirm');
    expect(confirm.textContent).toContain('Create issue');
    await userEvent.click(confirm);
    expect(publish).toHaveBeenCalledWith('todo-a');
  });

  it.each([
    ['wont_fix', 'Not planned'],
    ['invalid', 'Not planned'],
    ['duplicate', 'Duplicate'],
  ] as const)(
    'previews the GitHub reason for %s and omits the withheld sentence without workflow labels',
    async (resolution, reason) => {
      dialog = {
        kind: 'publish',
        todo: { ...TODO, status: 'done', resolution, labels: ['bug', 'priority-high'] },
      };
      render(<PublishTaskDialog />);
      expect(dialogText()).not.toContain('stay local');
      expect(dialogText()).toContain(reason);
      await userEvent.click(screen.getByTestId('tasks-github-publish-cancel'));
      expect(closeDialog).toHaveBeenCalledOnce();
    },
  );
});
