import { expect, type Page } from '@playwright/test';

export async function expandActivity(page: Page): Promise<void> {
  const toggle = page.getByTestId('session-panel-activity-toggle');
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/** A background task started by this tool call. */
export function backgroundTask(id: string, kind: 'agent' | 'other', toolUseId: string) {
  return {
    id,
    kind,
    toolName: kind === 'other' ? 'Monitor' : 'Bash',
    toolUseId,
    command: id,
    description: id,
    outputPath: null,
    startedAt: Date.now() - 60_000,
    endedAt: null,
    status: 'running',
    lastOutputLine: null,
    summary: null,
    usage: null,
  };
}

/** Answers every session's task list: the mock adapter tracks only background work of its own. */
export async function answerBackgroundTasks(page: Page, tasks: ReturnType<typeof backgroundTask>[]): Promise<void> {
  await page.route(/\/api\/chats\/[^/]+\/background-tasks$/, (route) =>
    route.fulfill({
      json: { success: true, data: { tasks } },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
}
