import { describe, it, expect } from 'vitest';
import type { AutomationCreateInput, AutomationSummary, SetupAdvisorReport } from '@qlan-ro/mainframe-types';
import * as api from '../automations';
import { getAutomationRecommendations } from '../setup-advisor';
import { DELETE, GET, POST, reply, send, itSendsRoutes, withLocalDaemon } from './route-harness';

withLocalDaemon();

const AUTOMATION: AutomationSummary = {
  id: 'auto-1',
  name: 'Daily standup',
  scope: 'global',
  projectId: null,
  enabled: true,
  definition: { triggers: [], steps: [] },
  createdAt: 1,
  updatedAt: 1,
};
const INPUT: AutomationCreateInput = {
  name: 'Daily standup',
  scope: 'global',
  definition: { triggers: [], steps: [] },
};
const RUN = { id: 'run-1', automationId: 'auto-1', status: 'running', trigger: { kind: 'manual' }, startedAt: 1 };
const DEVICE = { deviceCode: 'dc-1', userCode: 'WDJB-MJHT', verificationUri: 'https://x', interval: 5, expiresIn: 9 };
const REPORT: SetupAdvisorReport = {
  fingerprint: {
    languages: ['typescript'],
    frameworks: ['react'],
    databases: [],
    externalApis: [],
    testing: [],
    tooling: [],
    gitHost: null,
    hasClaudeConfig: false,
    hasEnvFiles: false,
    hasLockFiles: false,
    dirs: [],
    fileCount: 3,
    signals: ['TypeScript', 'React'],
  },
  recommendations: [],
};

const A = '/api/automations';
const CRED = '/api/automation-credentials';

describe('automation routes', () => {
  itSendsRoutes([
    { name: 'listAutomations', call: () => api.listAutomations(), url: A, init: GET, data: [AUTOMATION] },
    {
      name: 'createAutomation',
      call: () => api.createAutomation(INPUT),
      url: A,
      init: send('POST', INPUT),
      data: AUTOMATION,
    },
    {
      name: 'getAutomation encodes the id',
      call: () => api.getAutomation('auto 1'),
      url: `${A}/auto%201`,
      init: GET,
      data: AUTOMATION,
    },
    {
      name: 'updateAutomation',
      call: () => api.updateAutomation('auto-1', { ...INPUT, expectedUpdatedAt: 123 }),
      url: `${A}/auto-1`,
      init: send('PUT', { ...INPUT, expectedUpdatedAt: 123 }),
      data: AUTOMATION,
    },
    {
      name: 'deleteAutomation resolves void',
      call: () => api.deleteAutomation('auto-1'),
      url: `${A}/auto-1`,
      init: DELETE,
    },
    {
      name: 'setAutomationEnabled',
      call: () => api.setAutomationEnabled('auto-1', false),
      url: `${A}/auto-1/enabled`,
      init: send('PATCH', { enabled: false }),
      data: AUTOMATION,
    },
    {
      name: 'startAutomationRun',
      call: () => api.startAutomationRun('auto-1'),
      url: `${A}/auto-1/runs`,
      init: POST,
      data: RUN,
    },
    {
      name: 'registerAutomationWebhook encodes both ids',
      call: () => api.registerAutomationWebhook('auto 1', 'trig 1'),
      url: `${A}/auto%201/webhooks/trig%201/register`,
      init: POST,
      data: { hookId: 'hook-1', url: 'http://x/hook-1', lastDeliveryAt: null },
    },
    {
      name: 'listAutomationRuns',
      call: () => api.listAutomationRuns('auto-1'),
      url: `${A}/auto-1/runs`,
      init: GET,
      data: [],
    },
    {
      name: 'getAutomationRun',
      call: () => api.getAutomationRun('run-1'),
      url: '/api/automation-runs/run-1',
      init: GET,
      data: { run: RUN, timeline: [] },
    },
    {
      name: 'getAutomationStepOutput encodes the step',
      call: () => api.getAutomationStepOutput('run-1', 'list#0'),
      url: '/api/automation-runs/run-1/output?step=list%230',
      init: GET,
      data: { output: '{"prs":[]}' },
    },
    {
      name: 'cancelAutomationRun',
      call: () => api.cancelAutomationRun('run-1'),
      url: '/api/automation-runs/run-1/cancel',
      init: POST,
    },
    {
      name: 'listAutomationInteractions',
      call: () => api.listAutomationInteractions(),
      url: '/api/automation-interactions',
      init: GET,
      data: [],
    },
    {
      name: 'respondAutomationInteraction wraps the response',
      call: () => api.respondAutomationInteraction('int-1', { choice: 'yes' }),
      url: '/api/automation-interactions/int-1/respond',
      init: send('POST', { response: { choice: 'yes' } }),
    },
    {
      name: 'listAutomationActions',
      call: () => api.listAutomationActions(),
      url: '/api/automation-actions',
      init: GET,
      data: [],
    },
    {
      name: 'listAutomationCredentialLabels',
      call: () => api.listAutomationCredentialLabels(),
      url: CRED,
      init: GET,
      data: { labels: ['github'] },
    },
    {
      name: 'getAutomationCredential',
      call: () => api.getAutomationCredential('github'),
      url: `${CRED}/github`,
      init: GET,
      data: { label: 'github', kind: 'token' },
    },
    {
      name: 'putAutomationCredential',
      call: () => api.putAutomationCredential('github', 'secret123'),
      url: `${CRED}/github`,
      init: send('PUT', { token: 'secret123' }),
    },
    {
      name: 'deleteAutomationCredential',
      call: () => api.deleteAutomationCredential('github'),
      url: `${CRED}/github`,
      init: DELETE,
    },
    {
      name: 'startGithubDeviceFlow',
      call: () => api.startGithubDeviceFlow(),
      url: `${CRED}/github/device/start`,
      init: POST,
      data: DEVICE,
    },
    {
      name: 'getGithubDeviceFlowStatus',
      call: () => api.getGithubDeviceFlowStatus(),
      url: `${CRED}/github/device/status`,
      init: GET,
      data: { configured: true },
    },
    {
      name: 'pollGithubDeviceFlow',
      call: () => api.pollGithubDeviceFlow('dc-1'),
      url: `${CRED}/github/device/poll`,
      init: send('POST', { deviceCode: 'dc-1' }),
      data: { status: 'pending' },
    },
    {
      name: 'getAutomationRecommendations encodes the project id',
      call: () => getAutomationRecommendations('proj/one two'),
      url: '/api/projects/proj%2Fone%20two/automation-recommendations',
      init: GET,
      data: REPORT,
    },
  ]);

  it('surfaces the 501 the GitHub connect UI branches on', async () => {
    reply({ error: "GitHub connection isn't set up yet" }, 501);
    await expect(api.startGithubDeviceFlow()).rejects.toMatchObject({ status: 501 });
  });
});

const RECOMMENDATION = {
  id: 'mcp-supabase',
  category: 'mcp',
  title: 'Add the Supabase MCP server',
  signal: '@supabase/supabase-js in package.json',
  why: 'Query your database from Claude Code.',
  command: 'claude mcp add supabase npx @supabase/mcp-server',
  adapters: ['claude'],
  provenance: 'vendor-official',
};

describe('setup advisor report validation', () => {
  const noCommand: Partial<typeof RECOMMENDATION> = { ...RECOMMENDATION };
  delete noCommand.command;
  const snakeBase: Partial<SetupAdvisorReport['fingerprint']> = { ...REPORT.fingerprint };
  delete snakeBase.hasClaudeConfig;

  it.each([
    ['a recommendation without its command', { ...REPORT, recommendations: [noCommand] }, 'recommendations.0.command'],
    [
      'a snake_case fingerprint',
      { fingerprint: { ...snakeBase, has_claude_config: false }, recommendations: [] },
      'fingerprint.hasClaudeConfig',
    ],
  ])('names the offending path for %s', async (_what, data, path) => {
    reply({ success: true, data });
    await expect(getAutomationRecommendations('proj-1')).rejects.toThrow(
      `The worker returned a report this app can't read (at ${path}).`,
    );
  });

  it('drops fields this app does not know about instead of failing', async () => {
    reply({
      success: true,
      data: {
        fingerprint: { ...REPORT.fingerprint, packageManagers: ['pnpm'] },
        recommendations: [{ ...RECOMMENDATION, confidence: 0.9 }],
      },
    });
    expect(await getAutomationRecommendations('proj-1')).toEqual({ ...REPORT, recommendations: [RECOMMENDATION] });
  });
});
