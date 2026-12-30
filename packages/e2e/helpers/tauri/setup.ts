import { execSync } from 'child_process';
import { mkdtempSync, mkdirSync, writeFileSync, realpathSync, rmSync } from 'fs';
import { homedir } from 'os';
import path from 'path';
import type { Page } from '@playwright/test';
import { daemonFetch } from '../../fixtures/daemon.js';
import { sessionsSidebar, composer } from './page-objects.js';
import { unfoldProject } from './projects.js';
import { waitConnected } from './wait.js';

const DEFAULT_CLAUDE_MD =
  '# E2E Test Project\n\nAutomated test environment. Do not use plan mode. Execute tool calls directly.\n';
const NOTIFY_DEFINITION = {
  triggers: [],
  steps: [{ id: 'n1', kind: 'notify', message: ['done'] }],
};

export interface TauriProject {
  projectPath: string;
  projectId: string;
}

/** Seed a project via REST. MUST be called before navigating, OR followed by reload():
 *  useProjects fetches once on mount and POST /api/projects broadcasts nothing. */
export async function createTauriProject(page: Page | undefined, opts?: { claudeMd?: string }): Promise<TauriProject> {
  const tmpBase = path.join(homedir(), 'tmp');
  mkdirSync(tmpBase, { recursive: true });
  const projectPath = realpathSync(mkdtempSync(path.join(tmpBase, 'mf-e2e-')));
  execSync(
    'git init -b main && git -c user.email=e2e@mainframe.test -c user.name="Mainframe E2E" commit --allow-empty -m "init"',
    { cwd: projectPath, stdio: 'pipe' },
  );
  writeFileSync(path.join(projectPath, 'CLAUDE.md'), opts?.claudeMd ?? DEFAULT_CLAUDE_MD);
  writeFileSync(path.join(projectPath, 'index.ts'), 'export const greeting = "hello";\n');

  const res = await daemonFetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: projectPath, name: path.basename(projectPath) }),
  });
  if (!res.ok && res.status !== 409) {
    throw new Error(`createTauriProject: POST /api/projects failed (${res.status} ${await res.text()})`);
  }
  const body = (await res.json()) as { data?: { id?: string } };
  const projectId = body.data?.id;
  if (!projectId) throw new Error(`createTauriProject: no project id (${JSON.stringify(body)})`);

  if (page) {
    await page.reload();
    await waitConnected(page);
  }
  return { projectPath, projectId };
}

/** Create a chat via REST and select its row (uses data-chat-id). Returns the chat id. */
export async function createTauriChat(
  page: Page,
  projectId: string,
  permissionMode: 'default' | 'acceptEdits' | 'plan' | 'yolo' = 'default',
  adapterId = process.env['E2E_MODE'] === 'mock' ? 'mock-cli' : 'claude',
): Promise<string> {
  const wantsPlanMode = permissionMode === 'plan';
  const createMode = wantsPlanMode ? 'default' : permissionMode;
  const res = await daemonFetch('/api/chats', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId, adapterId, permissionMode: createMode }),
  });
  if (!res.ok) throw new Error(`createTauriChat: POST /api/chats failed (${res.status} ${await res.text()})`);
  const created = (await res.json()) as { data?: { id?: string } };
  const chatId = created.data?.id;
  if (!chatId) throw new Error(`createTauriChat: no chat id (${JSON.stringify(created)})`);

  const sidebar = sessionsSidebar(page);
  const row = sidebar.row(chatId);
  try {
    await unfoldProject(page, projectId);
    await row.waitFor({ timeout: 12_000 });
  } catch {
    // chat.created broadcast occasionally missed — reload to force a list resync, then retry.
    await page.reload();
    await waitConnected(page, 15_000);
    await unfoldProject(page, projectId);
    await row.waitFor({ timeout: 15_000 });
  }
  await sidebar.open(chatId);
  // The chat before it keeps its composer up until the switch, and would take what is typed next.
  await page.locator(`[data-testid="chat-thread-viewport"][data-mf-chat-id="${chatId}"]`).waitFor({ timeout: 12_000 });
  await composer(page).input().waitFor({ timeout: 12_000 });

  if (wantsPlanMode) {
    // Plan mode has no toggle in the composer: a chat enters it from the provider
    // setting or the agent, so the suite sets it on the chat and waits for the status.
    const patched = await daemonFetch(`/api/chats/${chatId}/config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planMode: true }),
    });
    if (!patched.ok) throw new Error(`createTauriChat: plan mode failed (${patched.status})`);
    await page.locator('[data-testid="composer-permission-mode-select"][data-planning]').waitFor({ timeout: 10_000 });
  }
  return chatId;
}

/** Seed an automation via REST. Returns its id. Nothing broadcasts a create — the
 *  caller must force a re-fetch (reload or active-project switch) to see it. */
export async function createTauriAutomation(opts: { name: string; projectId?: string }): Promise<string> {
  const body = opts.projectId
    ? { name: opts.name, scope: 'project', projectId: opts.projectId, definition: NOTIFY_DEFINITION }
    : { name: opts.name, scope: 'global', definition: NOTIFY_DEFINITION };

  const res = await daemonFetch('/api/automations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw new Error(`createTauriAutomation: POST /api/automations failed (${res.status} ${await res.text()})`);
  const created = (await res.json()) as { data?: { id?: string } };
  const automationId = created.data?.id;
  if (!automationId) throw new Error(`createTauriAutomation: no automation id (${JSON.stringify(created)})`);
  return automationId;
}

export function cleanupTauriProject(project?: TauriProject): void {
  if (!project) return;
  rmSync(project.projectPath, { recursive: true, force: true });
}

/** Makes the mock the provider of what the app creates by itself: a page's coordinator and a new bot. */
export async function useMockByDefault(): Promise<void> {
  const res = await daemonFetch('/api/settings/general', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ defaultAdapterId: 'mock-cli' }),
  });
  if (!res.ok) throw new Error(`useMockByDefault failed (${res.status} ${await res.text()})`);
}
