import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';
// Seeding helpers: realistic, stable projects and sessions, so boards read like the app in use and
// re-capturing an unchanged screen gives the same board.
import { createHash } from 'node:crypto';
import { CAPTURE_TIME } from './determinism.mts';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { daemonFetch } from '../../../packages/e2e/fixtures/daemon.js';
import { waitConnected } from '../../../packages/e2e/helpers/tauri/wait.js';
import { workspace } from '../../../packages/e2e/helpers/tauri/page-objects.js';
import { createTauriChat } from '../../../packages/e2e/helpers/tauri/setup.js';
import { WORK_DIR } from './isolation.mts';
import type { Locator, Page } from '../../../packages/e2e/node_modules/@playwright/test/index.mjs';

const scope = new AsyncLocalStorage<{ dataDir: string; aliases: Map<string, string> }>();

export function withCaptureSeed<T>(dataDir: string, run: () => T): T {
  return scope.run({ dataDir, aliases: new Map() }, run);
}

function fixture() {
  const state = scope.getStore();
  if (!state) throw new Error('Missing isolated capture seed scope');
  return state;
}

export function captureAliases(): [string, string][] {
  return [...fixture().aliases];
}

const PROJECTS_DIR = path.join(WORK_DIR, 'projects');

/** What the run's own paths are drawn as on the boards, longest first. */
export const PATH_ALIASES: [string, string][] = [
  [PROJECTS_DIR, '~/Code'],
  [PROJECTS_DIR.replaceAll('/', '/<wbr>'), '~/<wbr>Code'],
  [path.join(WORK_DIR, 'home'), '~'],
];

async function api<T>(method: string, route: string, body?: unknown): Promise<T> {
  const res = await daemonFetch(route, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${route} failed (${res.status} ${await res.text()})`);
  return ((await res.json()) as { data: T }).data;
}

const DEFAULT_FILES: Record<string, string> = {
  'CLAUDE.md': '# Project\n\nUse pnpm. Run the tests before every commit.\n',
  'index.ts': 'export const greeting = "hello";\n',
};

/** A fresh git project, registered with the daemon. Returns its id. */
export async function seedProject(name: string, files: Record<string, string> = DEFAULT_FILES): Promise<string> {
  const dir = path.join(PROJECTS_DIR, name);
  rmSync(dir, { recursive: true, force: true });
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.email=capture@mainframe.test', '-c', 'user.name=Capture', ...args], {
      cwd: dir,
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: new Date(CAPTURE_TIME).toISOString(),
        GIT_COMMITTER_DATE: new Date(CAPTURE_TIME).toISOString(),
      },
    });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'Initial commit');
  const id = createHash('sha256')
    .update('~/Code/' + name)
    .digest('hex')
    .slice(0, 20);
  const stamp = new Date(CAPTURE_TIME).toISOString();
  const db = new DatabaseSync(path.join(fixture().dataDir, 'mainframe.db'));
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.prepare('INSERT INTO projects (id, name, path, created_at, last_opened_at) VALUES (?, ?, ?, ?, ?)').run(
      id,
      name,
      dir,
      stamp,
      stamp,
    );
  } finally {
    db.close();
  }
  return id;
}

export async function seedLinkedProject(page: Page) {
  const folders = ['checkout', 'checkout-tests'].map((name) => path.join(PROJECTS_DIR, name));
  for (const dir of folders) mkdirSync(dir, { recursive: true });
  const expectedFolders = folders.slice(0, 1);
  const { id } = await api<{ id: string }>('POST', '/api/projects/named', {
    name: 'Checkout',
    folders: expectedFolders,
  });
  fixture().aliases.set(id, 'checkout-project');
  await reload(page);
  return { id, addTests: () => api('PUT', `/api/projects/${id}/folders`, { expectedFolders, folders }) };
}

/** The app reads its project list once, on mount: call after seeding the projects of a group. */
export async function reload(page: Page): Promise<void> {
  await page.reload();
  await waitConnected(page);
}

export async function createCaptureChat(
  page: Page,
  projectId: string,
  key: string,
  permissionMode?: Parameters<typeof createTauriChat>[2],
): Promise<string> {
  const id = await createTauriChat(page, projectId, permissionMode);
  await page.locator(`[data-chat-column][data-conversation="${id}"]`).getByTestId('chat-composer-input').waitFor();
  await page.mouse.move(1, 1);
  const stableId = createHash('sha256')
    .update(JSON.stringify([projectId, key, fixture().aliases.size]))
    .digest('hex');
  fixture().aliases.set(id, stableId.slice(0, 20));
  return id;
}

/** Creates, opens and names a session. */
export async function seedChat(page: Page, projectId: string, title: string): Promise<string> {
  const id = await createCaptureChat(page, projectId, title);
  await renameChat(page, id, title);
  return id;
}

/** Call again after a turn has run: the first reply renames a session. */
export async function renameChat(page: Page, id: string, title: string): Promise<void> {
  await api('PATCH', `/api/chats/${id}/title`, { title });
  await page.locator(`[data-testid="sessions-row"][data-chat-id="${id}"]`, { hasText: title }).waitFor();
}

/** Answers `GET url` with `data`, for state the mock daemon has no source for. */
export async function stub(page: Page, url: string | RegExp, data: unknown): Promise<void> {
  await page.route(url, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { success: true, data }, headers: { 'access-control-allow-origin': '*' } })
      : route.fallback(),
  );
}

/** Makes a route fail, for error states. */
export async function fail(page: Page, url: string | RegExp, error: string, method = 'GET'): Promise<void> {
  await page.route(url, (route) =>
    route.request().method() === method
      ? route.fulfill({
          status: 500,
          json: { success: false, error },
          headers: { 'access-control-allow-origin': '*' },
        })
      : route.fallback(),
  );
}

/** For a time that depends on how fast the capture was. */
export async function setText(shown: Locator, text: string): Promise<void> {
  await shown.evaluate((el, fixed) => void (el.textContent = fixed), text);
}

/** Parks the pointer where it hovers nothing, so no hover leaks into the next state. */
export async function parkPointer(page: Page): Promise<void> {
  await page.mouse.move(1, 1);
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    document.documentElement.toggleAttribute('data-capture-parked', true);
    for (const used of ['pointerdown', 'keydown', 'input']) {
      const leave = () => document.documentElement.removeAttribute('data-capture-parked');
      window.addEventListener(used, leave, { capture: true, once: true });
    }
  });
}

/** Opens a session from the sidebar. */
export async function openSession(page: Page, chatId: string): Promise<void> {
  await page.locator(`[data-testid="sessions-row"][data-chat-id="${chatId}"]`).click();
  await page.mouse.move(1, 1);
  await page.locator(`[data-chat-column][data-conversation="${chatId}"]`).getByTestId('chat-composer-input').waitFor();
}

/** Closes whatever menu, popover or dialog the previous state left open. */
export async function escape(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  // Not just closed but unmounted: a menu animating out would answer the next state's test ids too.
  await page.waitForFunction(() => !document.querySelector('[role="menu"], [role="dialog"]'));
  await parkPointer(page);
}

const HOUR = 3_600_000;

/** The mock daemon has no plan usage. */
export async function stubUsage(page: Page): Promise<void> {
  const now = CAPTURE_TIME;
  // Half an hour of slack keeps the rounded "resets in 3h" the same for as long as a run takes.
  const window = (kind: string, usedPercent: number, hours: number) => ({
    kind,
    usedPercent,
    resetsAt: now + hours * HOUR + HOUR / 2,
    observedAt: now,
  });
  await stub(page, /\/api\/providers\/claude\/quota$/, {
    status: 'ok',
    session: window('session', 42, 3),
    weekly: window('weekly', 61, 52),
    modelWindows: [],
    observedAt: now,
  });
  await stub(page, /\/api\/providers\/codex\/quota$/, {
    status: 'ok',
    session: window('session', 18, 4),
    weekly: window('weekly', 35, 90),
    modelWindows: [],
    observedAt: now,
  });
}

export async function stubGoogleUsage(page: Page): Promise<void> {
  await stubUsage(page);
  const window = (kind: string, label: string, usedPercent: number, hours: number) => ({
    kind,
    label,
    usedPercent,
    resetsAt: CAPTURE_TIME + hours * HOUR,
    observedAt: CAPTURE_TIME,
  });
  await stub(page, /\/api\/providers\/agy\/quota$/, {
    status: 'ok',
    session: window('session', 'Gemini', 42, 2),
    weekly: window('weekly', 'Gemini', 18, 60),
    modelWindows: [window('session', 'Claude & GPT', 86, 3), window('weekly-model', 'Claude & GPT', 31, 72)],
    observedAt: CAPTURE_TIME,
  });
}

export interface Workbench {
  atlas: string;
  ledger: string;
  /** Session ids, newest last. */
  chats: string[];
}

const SESSIONS: ['atlas' | 'ledger', string][] = [
  ['ledger', 'Reconcile the November export'],
  ['ledger', 'Add idempotency keys to transfers'],
  ['atlas', 'Trim the bundle below 300 kB'],
  ['atlas', 'Fix the flaky checkout test'],
  ['ledger', 'Document the webhook retries'],
  ['atlas', 'Where is greeting defined?'],
];

/** Two projects and six sessions: the populated window most boards start from. */
export async function seedWorkbench(page: Page, atlasFiles?: Record<string, string>): Promise<Workbench> {
  const atlas = await seedProject('atlas-web', atlasFiles);
  const ledger = await seedProject('ledger-api');
  await reload(page);
  const chats: string[] = [];
  for (const [project, title] of SESSIONS) {
    chats.push(await seedChat(page, project === 'atlas' ? atlas : ledger, title));
  }
  return { atlas, ledger, chats };
}

/** Files a workspace state opens: one per kind of name a tab has to cope with. */
export const WORKSPACE_FILES: Record<string, string> = {
  ...DEFAULT_FILES,
  'UsageCapsule.tsx': 'export function UsageCapsule() {\n  return <button className="capsule">42%</button>;\n}\n',
  'use-quota.ts': 'export const useQuota = () => ({ percent: 42 });\n',
  'quota.rs': 'pub fn percent() -> u8 {\n    42\n}\n',
};

/** Shows the workspace and opens files in it as kept tabs; the last one is selected. */
export async function openWorkspaceFiles(page: Page, files: string[]): Promise<void> {
  if ((await page.getByTestId('workspace-surface').count()) === 0) {
    await page.getByTestId('surface-rail-workspace').click();
    await page.getByTestId('workspace-surface').waitFor();
  }
  for (const file of files) {
    await workspace(page).openFilePicker();
    await page.getByTestId('file-picker-input').fill(file);
    await page.locator('[data-testid^="file-picker-row-"]', { hasText: file }).first().click();
    const tab = workspace(page).tab(file);
    await tab.waitFor();
    // A picked file opens as a preview the next one would replace.
    await tab.dblclick();
  }
}
