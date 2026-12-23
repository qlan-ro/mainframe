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
  templateId: 't',
  templateRevision: 2,
  name: 'Designer',
  adapterId: 'claude',
  model: 'opus',
  createdBy: 'mem-james',
  createdAt: '2026-12-01T00:00:00Z',
};
const knowledge = { instructions: 'Use titles.', revision: 2, authorId: 'mem-james', updatedAt: null, entries: [] };

export const cloud = {
  offline: false,
  writes: [] as CloudRequest[],
  /** What a member reads of the coordinator right now. */
  coordinator: { name: 'Atlas', revision: 4 },
  /** The project's settings in Cloud right now. */
  settings: { sharedBotVoice: false, revision: 1 },
};

/** Signs in as a member of the shared project that `p` is linked to, and reads the workspace once. */
export async function signIn(role: 'owner' | 'member') {
  Object.assign(cloud, { offline: false, writes: [], coordinator: { name: 'Atlas', revision: 4 } });
  cloud.settings = { sharedBotVoice: false, revision: 1 };
  const mine = members.find((m) => m.role === role)!;
  const project: CloudProject = {
    id: 'north',
    name: 'Northwind',
    membershipId: mine.membershipId,
    role,
    coordinatorName: 'Atlas',
    coordinatorRevision: 4,
  };
  const answers: [RegExp, unknown][] = [
    [/\/workspace$/, { projects: [project], issues: [], invitations: [] }],
    [/\/knowledge$/, knowledge],
    [/\/members$/, members],
    [/\/workers$/, workers],
    [/\/(shared-)?bots$/, [designer]],
    [/\/coordinator$/, { name: 'Ada', revision: 5 }],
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
    else if (request.path.endsWith('/coordinator')) return { status: 200, body: { data: cloud.coordinator } };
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
