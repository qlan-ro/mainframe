import type {
  Credential,
  CredentialGrant,
  CredentialRequest,
  CredentialStatus,
} from '../../../../../packages/types/src/index.js';
import { openChats, openView } from '../../../../../packages/e2e/helpers/tauri/navigation.js';
import {
  openAddWorker,
  openWorkers,
  pairWorker,
  renameWorker,
  stubWorker,
} from '../../../../../packages/e2e/helpers/tauri/workers.js';
import { CAPTURE_TIME } from '../../determinism.mts';
import { parkPointer, seedWorkbench, stub, stubUsage } from '../../seed.mts';
import { stubVoice } from './navigation.mts';
import type { CaptureArea, CaptureContext } from '../../types.mts';

type Page = CaptureContext['page'];
const DAY = 86_400_000;
const at = (daysAgo: number) => new Date(CAPTURE_TIME - daysAgo * DAY).toISOString();

const HOST = '127.0.0.1:58202';
const WORKER = 'http://' + HOST;

export function addWorkers(area: CaptureArea) {
  area.boards.push({
    file: 'Settings-Workers',
    title: 'Settings — account and workers',
    subtitle: 'The machines a person runs sessions on, and how one is added.',
    width: 3072,
  });
  area.groups.push({
    board: 'Settings-Workers',
    before: stubUsage,
    seed: async ({ page }) => {
      await seedWorkbench(page);
      await stubWorker(page, WORKER);
      await openAddWorker(page);
      await page.getByTestId('daemon-add-url').fill(WORKER);
      await page.getByTestId('daemon-add-verify').click();
      await page.getByTestId('daemon-add-reachable').waitFor();
      await parkPointer(page);
    },
    states: [
      { id: 'address', caption: '**Add worker.** Its address is checked before anything else is asked.', wait: 800 },
      {
        id: 'code',
        caption: '**Pair it.** The code shows on the worker.',
        setup: async ({ page }) => {
          await page.getByTestId('daemon-add-continue').click();
          await page.getByTestId('daemon-pair-code').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
      {
        id: 'list',
        caption: '**Account and workers.** Each worker says whether it answers. This Mac can’t be removed.',
        setup: async ({ page }) => {
          await page.getByTestId('daemon-add-back').click();
          await page.getByTestId('daemon-add-cancel').click();
          await pairWorker(page, WORKER);
          await page.getByTestId('daemon-add-confirm').waitFor({ state: 'detached' });
          await openWorkers(page);
          await renameWorker(page, HOST, 'Studio');
          await parkPointer(page);
        },
        wait: 1_200,
      },
    ],
  });
  area.groups.push({
    board: 'Settings-Workers',
    before: async (page) => {
      await stubUsage(page);
      await stub(page, '**/api/tunnel/status', { running: true, verified: true, url: 'https://studio.example.test' });
      await stub(page, '**/api/auth/pair-status?*', { paired: false });
      await page.route('**/api/auth/pair', (route) =>
        route.fulfill({
          json: { success: true, data: { pairingCode: 'ABC123' } },
          headers: { 'access-control-allow-origin': '*' },
        }),
      );
    },
    seed: async ({ page }) => {
      await seedWorkbench(page);
      await openPane(page, 'remote-access');
      await page.getByTestId('pairing-start').click();
      await page.getByTestId('pairing-code-copy').waitFor();
      await parkPointer(page);
    },
    states: [
      { id: 'pair-device', caption: 'Scan the code with the phone’s camera, or enter the address and the code.' },
      {
        id: 'paired',
        caption: 'The worker confirms the phone paired.',
        setup: async ({ page }) => {
          await stub(page, '**/api/auth/devices', [
            { deviceId: 'phone', deviceName: 'Studio phone', createdAt: at(0) },
          ]);
          await stub(page, '**/api/auth/pair-status?*', { paired: true });
          await page.getByText('Studio phone', { exact: true }).waitFor();
          await page
            .getByTestId('settings-remote-access-pairing-section')
            .getByText('Paired.', { exact: true })
            .waitFor();
        },
      },
    ],
  });
  area.groups.push({
    board: 'Settings-Workers',
    before: async (page) => {
      await stubUsage(page);
      await stub(page, '**/api/tunnel/status', { running: false, verified: false, url: null, waiting: true });
      await stub(page, '**/api/auth/devices', [{ deviceId: 'phone', deviceName: 'Studio phone', createdAt: at(0) }]);
    },
    seed: async ({ page }) => {
      await seedWorkbench(page);
      await openPane(page, 'remote-access');
      await page.getByText('Mainframe keeps trying').waitFor();
      await parkPointer(page);
    },
    states: [
      {
        id: 'tunnel-waits',
        caption: '**No network at the start.** The worker tries again by itself until the switch is turned off.',
      },
    ],
  });
}

const STATUS: CredentialStatus = {
  workerId: 'worker-this-mac',
  storage: 'keychain',
  plaintextAllowed: false,
  plaintextEntries: 0,
  signingKey: { keyId: 'key-1', registeredAt: at(40) },
};

const credential = (id: string, name: string, over: Partial<Credential>): Credential => ({
  id,
  name,
  purpose: 'agent',
  hosts: ['api.github.com'],
  access: 'read',
  storedIn: 'keychain',
  createdAt: at(30),
  updatedAt: at(12),
  lastUsedAt: at(1),
  ...over,
});

const CREDENTIALS = [
  credential('cred-1', 'GitHub releases', {}),
  credential('cred-2', 'Bank sandbox', { hosts: ['sandbox.bank.example'], access: 'read_write', lastUsedAt: null }),
];

const grant = (project: string): CredentialGrant => ({
  id: 'grant-1',
  credentialId: 'cred-1',
  grantee: { kind: 'project', id: project },
  access: 'read',
  duration: 'always',
  chatId: null,
  createdAt: at(12),
});

const request = (projectId: string): CredentialRequest => ({
  id: 'req-1',
  nonce: 'nonce',
  createdAt: CAPTURE_TIME,
  expiresAt: CAPTURE_TIME + DAY,
  workerId: STATUS.workerId,
  action: 'grant',
  credential: { ...CREDENTIALS[1]!, previousName: null },
  value: 'none',
  valueFrom: null,
  storage: null,
  grant: {
    grantee: { kind: 'project', id: projectId },
    access: 'read_write',
    duration: 'chat',
    chatId: null,
    granteeName: 'ledger-api',
    sessionName: 'Check the bank transfer',
    projectId,
    projectName: 'ledger-api',
    delegated: false,
  },
  newPublicKey: null,
});

async function openPane(page: Page, pane: string) {
  await openView(page, 'settings');
  await page.getByTestId('settings-nav-' + pane).click();
  await page.getByTestId('settings-pane-' + pane).waitFor();
}

export function addCredentials(area: CaptureArea) {
  area.boards.push({
    file: 'Settings-Credentials',
    title: 'Settings — credentials',
    subtitle:
      'What agents may use on a worker. Shown outside the Mac app, which has the buttons to add, edit and approve.',
    width: 3072,
  });
  area.groups.push({
    board: 'Settings-Credentials',
    before: async (page) => {
      await stubUsage(page);
      await stub(page, /\/api\/credentials\/status$/, STATUS);
      await stub(page, /\/api\/credentials\/[^/]+\/grants$/, []);
      await stub(page, /\/api\/credentials\/requests$/, []);
      await stub(page, /\/api\/credentials$/, []);
    },
    seed: async ({ page, vars }) => {
      vars.ledger = (await seedWorkbench(page)).ledger;
      await openPane(page, 'credentials');
      await page.getByTestId('credentials-empty').waitFor();
      await parkPointer(page);
    },
    states: [
      { id: 'empty', caption: '**Nothing saved yet.**' },
      {
        id: 'list',
        caption: '**Saved credentials.** Hosts, access, who uses each one, and a change that waits for approval.',
        setup: async ({ page, vars }) => {
          await openChats(page);
          await stub(page, /\/api\/credentials$/, CREDENTIALS);
          await stub(page, /\/api\/credentials\/cred-1\/grants$/, [grant(vars.ledger!)]);
          await stub(page, /\/api\/credentials\/requests$/, [request(vars.ledger!)]);
          await openPane(page, 'credentials');
          await page.getByTestId('credentials-row-cred-1').waitFor();
          await parkPointer(page);
        },
      },
    ],
  });
}

export function addVoice(area: CaptureArea) {
  area.boards.push({
    file: 'Settings-Voice',
    title: 'Settings — voice',
    subtitle: 'Talking to an agent, and having a reply read aloud.',
    width: 3072,
  });
  area.groups.push({
    board: 'Settings-Voice',
    before: async (page) => {
      await stubUsage(page);
      await stubVoice(page);
    },
    seed: async ({ page }) => {
      await seedWorkbench(page);
      await openPane(page, 'voice');
      await parkPointer(page);
    },
    states: [
      {
        id: 'pane',
        caption: '**Voice.** Whether this Mac has an OpenAI key, and the voice and speed that read a reply aloud.',
      },
      {
        id: 'setup',
        caption: '**First use in a chat.** It says who pays and what OpenAI receives.',
        setup: async ({ page }) => {
          await openChats(page);
          await page.getByTestId('chat-composer-voice').click();
          await page.getByTestId('voice-setup').waitFor();
          await parkPointer(page);
        },
        wait: 800,
      },
    ],
  });
}
