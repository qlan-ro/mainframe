import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import type { CloudIssue, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { useProjectsStore } from '@/store/projects';
import { useCloudAccount, type Account } from '../../cloud/account';
import { useKnownCloud } from '../../cloud/known';
import { claimNotes, releaseNotes } from '../../cloud/notes-owner';
import { CloudSync, refreshCloud } from '../../cloud/workspace';
import {
  createMockCloudApi,
  jamesMember,
  ownerProject,
  sampleIssue,
  workspaceAnswer,
} from '../../cloud-team/__tests__/fixtures';
import { HomeOverview } from '../HomeOverview';

vi.mock('@/features/cloud/account', async (original) => ({
  ...(await original<typeof import('@/features/cloud/account')>()),
  cloudConfigured: () => true,
}));

const fake = vi.hoisted(() => ({
  drafts: vi.fn(),
  sharesFailed: false,
  todos: [] as { id: string; project_id: string; status: string; title: string }[],
  threads: [] as unknown[],
  projects: [] as unknown[],
  openPage: vi.fn(),
}));
vi.mock('@/lib/api/todos', () => ({
  listTodos: async (_port: number, projectId: string) => fake.todos.filter((t) => t.project_id === projectId),
  moveTodo: async (_port: number, id: string, status: string) => {
    fake.todos = fake.todos.map((t) => (t.id === id ? { ...t, status } : t));
  },
}));
vi.mock('@/lib/api/artifacts', () => ({ listArtifactDrafts: fake.drafts }));
vi.mock('@/lib/api/projects', () => ({
  createNamedProject: async (_: number, name: string) => {
    fake.projects.push({ id: 'made', name });
    return { id: 'made' };
  },
  getProjects: async () => [...fake.projects],
}));
vi.mock('@/features/sessions/runtime/use-thread-items', () => ({ useThreadItems: () => fake.threads }));
vi.mock('@/features/projects/bot-directory', () => ({
  useOpenBot: () => fake.openPage,
  useOpenProjectPage: () => fake.openPage,
  useDirectoryEntries: () => new Map(),
}));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: useProjectsStore((s) => s.projects) }),
}));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAui: () => ({ threads: { switchToThread: vi.fn() } }),
}));

const mine = (over: Partial<CloudIssue> = {}): CloudIssue => ({
  ...sampleIssue,
  assigneeId: ownerProject.membershipId,
  ...over,
});
const published = (project: CloudProject, id: string, title: string, day: number) => ({
  id,
  projectId: project.id,
  title,
  latestVersion: 4,
  authorId: project.membershipId,
  publishedAt: `2026-12-${String(day).padStart(2, '0')}T09:00:00Z`,
  archived: false,
});

let workspace: ReturnType<typeof workspaceAnswer>;
/** What teammates share in any project. */
const shares: Pick<CloudShare, 'id' | 'title'>[] = [];

/** Signs in to a Cloud that serves `next`, or signs out without one. */
async function share(next?: Parameters<typeof workspaceAnswer>[0], artifacts: Record<string, unknown[]> = {}) {
  workspace = workspaceAnswer({ projects: [ownerProject], ...next });
  const account: Account = {
    api: createMockCloudApi({ workspace: async () => workspace }),
    profile: jamesMember,
    signal: new AbortController().signal,
    transport: async ({ path }) => {
      if (path.endsWith('/shares') && fake.sharesFailed) return { status: 503, body: { error: 'Offline' } };
      if (path.endsWith('/shares')) return { status: 200, body: { data: shares } };
      const id = Object.keys(artifacts).find((project) => path.includes(project));
      return { status: 200, body: { data: path.endsWith('/artifacts') && id ? artifacts[id] : [] } };
    },
  };
  await act(async () => {
    if (next) claimNotes(jamesMember.id);
    else {
      releaseNotes();
      useKnownCloud.setState({ known: null });
    }
    useCloudAccount.setState({ account: next ? account : null });
  });
}

async function update(next: Parameters<typeof workspaceAnswer>[0]) {
  workspace = { ...workspace, ...next };
  await act(refreshCloud);
}

/** What Today keeps on this device. */
const stored = () =>
  Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
    .filter((key) => key.startsWith('mf:my-work:today'))
    .map((key) => localStorage.getItem(key))
    .join();

function setProjects(projects: { id: string; name: string }[]) {
  fake.projects = projects;
  useProjectsStore.setState({ projects: [...projects] as never });
}

function renderHome() {
  return render(
    <DaemonPortProvider port={42231}>
      <TooltipProvider>
        <CloudSync />
        <HomeOverview conversation="assistant" />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
}

beforeEach(() => {
  shares.splice(0, shares.length, { id: 'share-1', title: 'Pricing copy' });
  fake.drafts.mockResolvedValue([]);
  fake.sharesFailed = false;
  fake.todos = [];
  fake.threads = [];
  setProjects([{ id: 'desk', name: 'Fieldnotes' }]);
});
afterEach(() => {
  vi.restoreAllMocks();
  useCloudAccount.setState({ account: null });
  useKnownCloud.setState({ known: null });
  releaseNotes();
  localStorage.clear();
});

export { fake, mine, published, renderHome, setProjects, share, shares, stored, update };
