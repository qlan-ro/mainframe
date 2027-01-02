import type { SharedBotSettings } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { createCloudApi, type CloudProject, type CloudRequest } from '@qlan-ro/mainframe-client-core/api/cloud';
import { useCloudAccount, type Account } from '../../../cloud/account';
import { clearKnownCloud } from '../../../cloud/known';
import { bindLocalProject, refreshCloud } from '../../../cloud/workspace';

const members = [
  { id: 'u1', name: 'James', membershipId: 'mem-james', role: 'owner', email: 'james@example.com' },
  { id: 'u2', name: 'Olivia', membershipId: 'mem-olivia', role: 'member', email: 'olivia@example.com' },
];
const workers = [
  { id: 'w', projectId: 'north', name: 'Build server', projectWide: true, retiredAt: null, revision: 1 },
];
const designer = {
  id: 'shared',
  projectId: 'north',
  workerId: 'w',
  workerName: 'Build server',
  audienceRevision: 1,
  name: 'Designer',
  adapterId: 'claude',
  model: 'opus',
  createdBy: 'mem-james',
  createdAt: '2026-12-01T00:00:00Z',
  removedAt: null,
  audience: 'project' as const,
};
const knowledge = {
  instructions: 'Use titles.',
  revision: 2,
  authorId: 'mem-james',
  updatedAt: null,
  entries: [] as unknown[],
};

export const cloud = {
  offline: false,
  writes: [] as CloudRequest[],
  /** What a member reads of the coordinator right now. */
  coordinator: { name: 'Coordinator', revision: 4 },
  /** The project's settings in Cloud right now. */
  settings: { sharedBotVoice: false, revision: 1 },
  knowledge,
  /** The shared bot as Cloud has it now. */
  bot: { ...designer, revision: 1, instructions: 'Follow the brand guide.' } as SharedBotSettings,
};

function sharedBot({ method, path, body }: CloudRequest) {
  const { revision, ...edit } = (body ?? {}) as Partial<SharedBotSettings>;
  const known = method === 'PUT' ? revision : Number(new URLSearchParams(path.split('?')[1]).get('revision'));
  if (method !== 'GET' && known !== cloud.bot.revision)
    return { status: 409, body: { code: 'stale_revision', error: 'This bot changed.' } };
  if (method === 'PUT') cloud.bot = { ...cloud.bot, ...edit, revision: cloud.bot.revision + 1 } as SharedBotSettings;
  if (method === 'DELETE') cloud.bot = { ...cloud.bot, removedAt: '2026-12-23T00:00:00Z' };
  return { status: 200, body: { data: structuredClone(cloud.bot) } };
}

/** Signs in as a member of the shared project that `p` is linked to, and reads the workspace once. */
export async function signIn(role: 'owner' | 'member') {
  Object.assign(cloud, { offline: false, writes: [], coordinator: { name: 'Coordinator', revision: 4 }, knowledge });
  cloud.bot = { ...designer, revision: 1, instructions: 'Follow the brand guide.' };
  cloud.settings = { sharedBotVoice: false, revision: 1 };
  const mine = members.find((m) => m.role === role)!;
  const project: CloudProject = {
    id: 'north',
    name: 'Northwind',
    membershipId: mine.membershipId,
    role,
    coordinatorName: 'Coordinator',
    coordinatorRevision: 4,
  };
  const answers: [RegExp, unknown][] = [
    [/\/workspace$/, { projects: [project], projectRevisions: {}, issues: [], invitations: [] }],
    [/\/members$/, members],
    [/\/workers$/, workers],
  ];
  const saveSettings = ({ sharedBotVoice, revision }: typeof cloud.settings) => {
    if (revision !== cloud.settings.revision)
      return { status: 409, body: { code: 'stale_revision', error: 'Changed meanwhile.' } };
    cloud.settings = { sharedBotVoice, revision: revision + 1 };
    return { status: 200, body: { data: cloud.settings } };
  };
  const transport: Account['transport'] = async (request) => {
    if (cloud.offline) throw new TypeError('offline');
    if (request.path.endsWith('/settings'))
      return request.method === 'PUT'
        ? saveSettings(request.body as typeof cloud.settings)
        : { status: 200, body: { data: cloud.settings } };
    if (request.method !== 'GET') cloud.writes.push(request);
    if (request.path.endsWith('/entries/launch') && request.method === 'PUT') {
      const { previous, text } = request.body as { previous: string; text: string };
      const entry = cloud.knowledge.entries[0] as { text: string };
      if (previous !== entry.text) return { status: 409, body: { code: 'stale_entry', error: 'The note changed.' } };
      entry.text = text;
      return { status: 200, body: { data: structuredClone(cloud.knowledge) } };
    }
    if (request.path.endsWith('/entries/launch') && request.method === 'DELETE') {
      cloud.knowledge = { ...cloud.knowledge, entries: [] };
      return { status: 200, body: { data: structuredClone(cloud.knowledge) } };
    }
    if (request.path.endsWith('/instructions')) {
      const { instructions } = request.body as { instructions: string };
      cloud.knowledge = { ...cloud.knowledge, instructions, revision: cloud.knowledge.revision + 1 };
    }
    if (/\/(knowledge|instructions|entries)$/.test(request.path))
      return { status: 200, body: { data: structuredClone(cloud.knowledge) } };
    if (request.path.includes('/shared-bots/')) return sharedBot(request);
    if (request.path.endsWith('/shared-bots'))
      return { status: 200, body: { data: cloud.bot.removedAt ? [] : [structuredClone(cloud.bot)] } };
    if (request.path.endsWith('/coordinator')) {
      if (request.method === 'PUT') {
        const { name, revision } = request.body as typeof cloud.coordinator;
        if (revision !== cloud.coordinator.revision) return { status: 409, body: { error: 'Changed meanwhile.' } };
        cloud.coordinator = { name, revision: revision + 1 };
      }
      return { status: 200, body: { data: cloud.coordinator } };
    }
    const data = answers.find(([path]) => path.test(request.path))?.[1] ?? [];
    return { status: 200, body: { data: structuredClone(data) } };
  };
  const { id, name } = mine;
  const signal = new AbortController().signal;
  const account: Account = { profile: { id, name }, api: createCloudApi(transport), signal, transport };
  useCloudAccount.setState({ account });
  bindLocalProject(account, project, 'p');
  await refreshCloud();
}

export function signOut() {
  useCloudAccount.setState({ account: null });
  clearKnownCloud();
}
