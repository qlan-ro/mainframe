import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ownerProject, memberProject, designerBot, createTemplateTransport } from './fixtures';
import type { CloudProject, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { projectBots } from '@/lib/api/project-bots';
import { resetBotDirectories } from '../../projects/bot-directory';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { BotTemplates } from '../index';

vi.mock('@/lib/api/project-bots', () => ({
  projectBots: {
    list: vi.fn().mockResolvedValue({ revision: 1, projectInstructions: '', myInstructions: '', bots: [] }),
    create: vi.fn(),
    skills: vi.fn(),
    open: vi.fn(),
    save: vi.fn(),
    consult: vi.fn(),
  },
}));
vi.mock('@/lib/toast', () => ({ mfToast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/store/adapters', () => ({
  useAdapters: () => [
    { id: 'claude', name: 'Claude Code', installed: true, models: [{ id: 'claude-sonnet-4-5', label: 'Sonnet 4.5' }] },
    { id: 'codex', name: 'Codex', installed: true, models: [] },
  ],
}));
vi.mock('@/store/settings', () => ({
  useSettingsStore: (selector: (s: { general: { defaultAdapterId: string } }) => unknown) =>
    selector({ general: { defaultAdapterId: 'claude' } }),
}));

const noop = () => undefined;

afterEach(() => {
  cleanup();
  resetBotDirectories();
  vi.clearAllMocks();
});

/** The Bots table's side of sharing: a bot's menu names the bot until the dialog closes. */
function Shareable({ transport }: { transport: CloudTransport }) {
  const [sharing, share] = useState<typeof designerBot>();
  return (
    <>
      <button onClick={() => share(designerBot)}>Share Designer</button>
      <BotTemplates
        transport={transport}
        project={ownerProject}
        bots={[designerBot]}
        sharing={sharing}
        onShareClosed={() => share(undefined)}
        localId="local-northwind"
      />
    </>
  );
}

describe('BotTemplates', () => {
  it('lets the owner review exact shared fields, cancel without publishing, and explicitly publish only allowed fields', async () => {
    const user = userEvent.setup();
    const { transport, requests } = createTemplateTransport();

    render(<Shareable transport={transport} />);

    await waitFor(() => expect(requests).toHaveLength(1));
    expect(screen.queryByText('Templates')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Share Designer' }));

    const shared = screen.getByTestId('bot-template-review-shared');
    expect(shared).toHaveTextContent('Designer');
    expect(shared).toHaveTextContent('Review layout hierarchy and contrast.');
    expect(shared).toHaveTextContent('design-critique');
    expect(shared).toHaveTextContent('accessibility');
    expect(shared).toHaveTextContent('Claude Code · Sonnet 4.5');
    expect(shared).toHaveTextContent('Ask first');

    const excluded = screen.getByTestId('bot-template-review-excluded');
    expect(excluded).toHaveTextContent(/conversations/i);
    expect(excluded).toHaveTextContent(/memory/i);
    expect(excluded).toHaveTextContent(/personal instructions/i);
    expect(excluded).toHaveTextContent(/credentials/i);

    await user.click(screen.getByTestId('bot-template-publish-cancel'));
    expect(requests.filter((r) => r.method === 'POST')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Share Designer' }));
    await user.click(screen.getByTestId('bot-template-publish-confirm'));

    expect(await screen.findByTestId('bot-template-row-tpl-1')).toBeVisible();
    const postReq = requests.find((r) => r.method === 'POST');
    expect(postReq).toBeDefined();
    const body = postReq?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      name: 'Designer',
      instructions: 'Review layout hierarchy and contrast.',
      skills: ['design-critique', 'accessibility'],
      adapterId: 'claude',
      model: 'claude-sonnet-4-5',
      delegation: 'ask',
    });
    expect(body).not.toHaveProperty('chatId');
    expect(body).not.toHaveProperty('myInstructions');
    expect(body).not.toHaveProperty('coordinator');
    expect(body).not.toHaveProperty('shared');
  });

  it('replaces a template via optimistic revision and reloads on 409 stale_revision', async () => {
    const user = userEvent.setup();
    const initial: CloudBotTemplate = {
      id: 'tpl-1',
      projectId: ownerProject.id,
      name: 'Designer',
      instructions: 'Old instructions',
      skills: ['design-critique'],
      adapterId: 'claude',
      model: null,
      delegation: 'ask',
      revision: 1,
      authorId: 'mem-james',
      updatedBy: 'mem-james',
      createdAt: '2026-12-19T00:00:00Z',
      updatedAt: '2026-12-19T00:00:00Z',
    };
    const { transport, store } = createTemplateTransport([initial]);

    render(
      <BotTemplates
        transport={transport}
        project={ownerProject}
        bots={[designerBot]}
        onShareClosed={noop}
        localId="local-northwind"
      />,
    );

    const row = await screen.findByTestId('bot-template-row-tpl-1');
    expect(row).toHaveTextContent('Old instructions');

    // Simulate a competing edit landing before the owner clicks Replace.
    store.set('tpl-1', { ...initial, revision: 2, instructions: 'Remote v2' });

    await user.click(screen.getByRole('button', { name: 'More for Designer' }));
    await user.click(screen.getByTestId('bot-template-replace-tpl-1'));
    await user.click(screen.getByTestId('bot-template-publish-confirm'));

    expect(await screen.findByTestId('bot-template-publish-error')).toHaveTextContent(/changed before your update/i);
    await waitFor(() => expect(screen.getByTestId('bot-template-row-tpl-1')).toHaveTextContent('Remote v2'));
  });

  it('hides owner controls from members and starts New bot from a template, keeps its model and opens no chat', async () => {
    const user = userEvent.setup();
    const template: CloudBotTemplate = {
      id: 'tpl-1',
      projectId: memberProject.id,
      name: 'Designer',
      instructions: 'Review layout hierarchy and contrast.',
      skills: ['design-critique', 'accessibility'],
      adapterId: 'claude',
      model: 'claude-sonnet-4-5',
      delegation: 'manual',
      revision: 2,
      authorId: 'mem-james',
      updatedBy: 'mem-james',
      createdAt: '2026-12-19T00:00:00Z',
      updatedAt: '2026-12-19T00:00:00Z',
    };
    const { transport } = createTemplateTransport([template]);
    vi.mocked(projectBots.skills).mockResolvedValue([{ name: 'design-critique', description: '' }]);
    vi.mocked(projectBots.create).mockResolvedValue({
      ...designerBot,
      id: 'bot-olivia-1',
      name: 'Olivia Designer',
      chatId: null,
      delegation: 'manual',
    });

    render(
      <DaemonPortProvider port={43000}>
        <BotTemplates
          transport={transport}
          project={memberProject}
          bots={[designerBot]}
          onShareClosed={noop}
          localId="local-olivia-northwind"
        />
      </DaemonPortProvider>,
    );

    expect(await screen.findByTestId('bot-template-row-tpl-1')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'More for Designer' })).toBeNull();

    await user.click(screen.getByTestId('bot-template-copy-tpl-1'));
    const dialog = screen.getByRole('dialog', { name: 'New bot' });
    expect(within(dialog).getByTestId('bot-instructions')).toHaveValue('Review layout hierarchy and contrast.');
    const nameInput = within(dialog).getByTestId('bot-name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Olivia Designer');
    const confirm = within(dialog).getByTestId('bot-create');
    await waitFor(() => expect(within(dialog).getByTestId('bot-skill-accessibility')).toHaveAttribute('data-missing'));
    expect(projectBots.skills).toHaveBeenCalledWith(43000, 'local-olivia-northwind', 'claude');
    expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await user.click(within(dialog).getByTestId('bot-skill-remove-accessibility'));
    await user.click(confirm);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(projectBots.create).toHaveBeenCalledExactlyOnceWith(43000, 'local-olivia-northwind', {
      name: 'Olivia Designer',
      instructions: 'Review layout hierarchy and contrast.',
      adapterId: 'claude',
      model: 'claude-sonnet-4-5',
      skills: ['design-critique'],
      delegation: 'manual',
    });
    expect(projectBots.open).not.toHaveBeenCalled();
  });

  it('ignores stale in-flight template list responses when switching projects', async () => {
    let resolveFirst!: (value: { status: number; body: unknown }) => void;
    const firstPromise = new Promise<{ status: number; body: unknown }>((resolve) => {
      resolveFirst = resolve;
    });
    const studioProject: CloudProject = {
      id: 'proj-studio',
      name: 'Studio',
      membershipId: 'mem-sam',
      role: 'member',
      coordinatorName: null,
      coordinatorRevision: 0,
    };
    const studioTemplate: CloudBotTemplate = {
      id: 'tpl-studio',
      projectId: 'proj-studio',
      name: 'Studio Writer',
      instructions: 'Write release notes.',
      skills: [],
      adapterId: null,
      model: null,
      delegation: 'ask',
      revision: 1,
      authorId: 'mem-sam',
      updatedBy: 'mem-sam',
      createdAt: '2026-12-19T00:00:00Z',
      updatedAt: '2026-12-19T00:00:00Z',
    };
    const transport: CloudTransport = (req) => {
      if (req.path.includes('proj-northwind')) return firstPromise;
      return Promise.resolve({ status: 200, body: { data: [studioTemplate] } });
    };

    const view = render(
      <BotTemplates
        transport={transport}
        project={ownerProject}
        bots={[designerBot]}
        onShareClosed={noop}
        localId="local-northwind"
      />,
    );

    view.rerender(
      <BotTemplates
        transport={transport}
        project={studioProject}
        bots={[designerBot]}
        onShareClosed={noop}
        localId="local-studio"
      />,
    );

    expect(await screen.findByTestId('bot-template-row-tpl-studio')).toBeVisible();
    resolveFirst({
      status: 200,
      body: {
        data: [
          {
            ...studioTemplate,
            id: 'tpl-stale',
            projectId: 'proj-northwind',
            name: 'Stale Northwind Bot',
          },
        ],
      },
    });

    await waitFor(() => {
      expect(screen.queryByTestId('bot-template-row-tpl-stale')).toBeNull();
      expect(screen.getByTestId('bot-template-row-tpl-studio')).toBeVisible();
    });
  });
});
