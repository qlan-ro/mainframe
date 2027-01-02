// A signed-in person and one shared project, answered in the browser: a run has no Mainframe Cloud.
import { openWorkers } from '../../../packages/e2e/helpers/tauri/workers.js';
import { CAPTURE_TIME } from './determinism.mts';
import type { Page } from '../../../packages/e2e/node_modules/@playwright/test/index.mjs';

/** What `run.sh` builds the UI for. Nothing listens there. */
const CLOUD = process.env['VITE_MAINFRAME_CLOUD_URL'] ?? 'http://127.0.0.1:4398';
const at = (hoursAgo: number) => new Date(CAPTURE_TIME - hoursAgo * 3_600_000).toISOString();

const JAMES = { id: 'user-james', name: 'James', membershipId: 'mem-james', role: 'owner' };
const OLIVIA = { id: 'user-olivia', name: 'Olivia', membershipId: 'mem-olivia', role: 'member' };

function sharedProject(id: string, name: string) {
  const project = { id, name, membershipId: JAMES.membershipId, role: 'owner', coordinatorName: null };
  const issue = (key: string, title: string, status: string, assigneeId: string | null, ago: number) => ({
    id: key,
    projectId: id,
    title,
    description: '',
    status,
    assigneeId,
    revision: 1,
    authorId: JAMES.membershipId,
    createdAt: at(ago + 20),
    updatedAt: at(ago),
  });
  return {
    project: { ...project, coordinatorRevision: 0 },
    issues: [
      issue('iss-1', 'Agree on the refund wording', 'open', JAMES.membershipId, 3),
      issue('iss-2', 'Test transfers with the bank’s sandbox', 'in_progress', OLIVIA.membershipId, 1),
      issue('iss-3', 'Collect the November statements', 'done', OLIVIA.membershipId, 26),
    ],
    worker: {
      id: 'worker-1',
      projectId: id,
      name: 'Team server',
      publicId: 'team-server',
      projectWide: true,
      retiredAt: null,
      workspaceId: null,
      revision: 1,
    },
  };
}

/** The first pattern that fits answers. */
function answers({ project, issues, worker }: ReturnType<typeof sharedProject>): [RegExp, unknown][] {
  return [
    [
      /\/auth\/device$/,
      {
        userCode: 'BRXK-7MTP',
        deviceCode: 'capture',
        verificationUri: 'https://cloud.example/activate',
        expiresIn: 900,
        interval: 1,
      },
    ],
    [/\/auth\/token$/, { accessToken: 'capture', refreshToken: 'capture', expiresIn: 86_400 }],
    [/\/me$/, { id: JAMES.id, name: JAMES.name }],
    [
      /\/workspace$/,
      {
        projects: [project],
        issues,
        revision: '1',
        noticesCursor: 0,
        projectRevisions: { [project.id]: '1' },
        notices: [],
      },
    ],
    [
      /\/issues\/iss-2\/comments$/,
      [
        {
          id: 'com-1',
          issueId: 'iss-2',
          authorId: OLIVIA.membershipId,
          body: 'The sandbox answers again since this morning.',
          createdAt: at(1),
        },
      ],
    ],
    [/\/issues\/iss-2$/, issues[1]],
    [/\/issues$/, issues],
    [/\/members$/, [JAMES, OLIVIA]],
    [
      /\/shares$/,
      [
        {
          id: 'release',
          projectId: project.id,
          ownerId: JAMES.membershipId,
          sourceId: 'branch_release',
          title: 'Release notes',
          revision: 1,
          audience: 'project',
          membershipIds: [],
          createdAt: at(2),
        },
      ],
    ],
    [/\/workers$/, [worker]],
    [/\/knowledge$/, { instructions: '', revision: 0, authorId: null, updatedAt: null, entries: [] }],
    [/\/settings$/, { sharedBotVoice: false, revision: 1 }],
    [/\/coordinator$/, { name: null, revision: 0 }],
    [/\/projects$/, [project]],
    [/\/projects\/[^/]+$/, project],
  ];
}

/** Shares a seeded project with a teammate and signs in. The sign-in lives in the page, so don't reload afterwards. */
export async function signInWithSharedProject(page: Page, projectId: string, name: string): Promise<void> {
  const known = answers(sharedProject(projectId, name));
  await page.route(`${CLOUD}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    const data = known.find(([pattern]) => pattern.test(pathname))?.[1] ?? [];
    return route.fulfill({ json: { data }, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.evaluate(([key, id]) => localStorage.setItem(key!, id!), [bindingKey(projectId), projectId]);
  await openWorkers(page);
  await page.getByTestId('cloud-sign-in').click();
}

/** Where the app keeps which local project is the shared one. */
const bindingKey = (projectId: string) =>
  'mf:project-link:' + JSON.stringify(['local', JAMES.id, projectId, JAMES.membershipId]);
