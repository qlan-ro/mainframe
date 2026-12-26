/**
 * §sessions-list — the windowed list as a whole, in a real browser: what the
 * parked project names do to the rows under them, what a narrow panel does
 * to a hovered row, and the row's hover card under the pointer and the keyboard.
 * jsdom lays nothing out, so none of this can be a unit test.
 *
 * Rows as such are sessions-rows.spec.ts.
 */
import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { seedChat } from '../helpers/tauri/chats.js';
import { unfoldProject } from '../helpers/tauri/projects.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { waitConnected } from '../helpers/tauri/wait.js';
import { assertOwnDaemon, DAEMON_PORT, daemonFetch, fetchRoute } from '../fixtures/daemon.js';
import { openChats, openView } from '../helpers/tauri/navigation.js';

/** Per project: enough of them that the first one's end is far below the fold. */
const CHATS = 25;

const scroller = (page: Page) => page.getByTestId('sidebar-scroll');
const scrollTo = (page: Page, top: number) => scroller(page).evaluate((el, y) => el.scrollTo({ top: y }), top);
const scrollTop = (page: Page) => scroller(page).evaluate((el) => el.scrollTop);

test.describe('§sessions-list Long list', () => {
  let app: TauriAppFixture;
  const projects: TauriProject[] = [];
  const chats: string[] = [];

  test.beforeAll(async () => {
    app = await launchTauriApp();
    for (let p = 0; p < 2; p++) {
      const project = await createTauriProject(app.page);
      projects.push(project);
      for (let i = 0; i < CHATS; i++) chats.push(await seedChat(project.projectId));
      await unfoldProject(app.page, project.projectId);
    }
    // The list reads its sessions in batches: until the last one is in, a row further down is another project's.
    await expect(sessionsSidebar(app.page).row(chats.at(-1)!)).toBeVisible({ timeout: 15_000 });
  });

  test.afterAll(async () => {
    await closeTauriApp(app);
    projects.forEach(cleanupTauriProject);
  });

  /** Each project name's edges, from the top of the list. */
  const heads = (page: Page) =>
    scroller(page).evaluate((list) => {
      const { top } = list.getBoundingClientRect();
      return [...list.querySelectorAll('[data-project-head]')].map((head) => {
        const box = head.getBoundingClientRect();
        return { name: head.textContent, top: Math.round(box.top - top), bottom: Math.round(box.bottom - top) };
      });
    });

  const parked = async (page: Page) => (await heads(page)).find(({ top, bottom }) => top <= 1 && bottom > 1);

  test('Shift+Tab never leaves the focused row under the parked project name', async () => {
    const { page } = app;
    await expect(async () => {
      await scrollTo(page, 500);
      expect(await scrollTop(page)).toBe(500);
      expect(await parked(page)).toBeDefined();
    }).toPass({ timeout: 10_000 });
    const buttons = page.locator('[data-testid="sessions-row"] [data-sidebar="menu-button"]');
    // In one step: the list draws only the rows near the view, so a row's index changes with the next draw.
    await buttons.evaluateAll((els) => {
      const { top } = document.querySelector('[data-testid="sidebar-scroll"]')!.getBoundingClientRect();
      const row = els.find((el) => el.getBoundingClientRect().top - top > 90) as HTMLElement;
      row.focus({ preventScroll: true });
    });

    for (let i = 0; i < 12; i++) {
      const before = await page.evaluateHandle(() => document.activeElement);
      await page.keyboard.press('Shift+Tab');
      await expect.poll(() => before.evaluate((el) => el === document.activeElement)).toBe(false);
      const focusedTop = () =>
        page.evaluate(() => {
          const row = document.activeElement?.closest('[data-testid="sessions-row"]');
          const list = document.querySelector('[data-testid="sidebar-scroll"]')!;
          return row ? Math.round(row.getBoundingClientRect().top - list.getBoundingClientRect().top) : null;
        });
      const { bottom } = (await parked(page))!;
      await expect.poll(focusedTop, { message: `press ${i}` }).toBeGreaterThanOrEqual(bottom);
    }
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  });

  test('the project whose sessions are at the top has its name parked there', async () => {
    const { page } = app;
    const parkedName = async () => (await parked(page))?.name;
    const nameAt = (index: number) => page.getByTestId(`project-home-${projects[index]!.projectId}`).textContent();
    await scrollTo(page, 200);
    const first = await parkedName();
    const order = [await nameAt(0), await nameAt(1)];
    expect(order).toContain(first?.trim());

    await scroller(page).evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    await expect.poll(parkedName).not.toBe(first);
    await scrollTo(page, 200);
    await expect.poll(parkedName).toBe(first);
  });

  test('the list is where it was after a trip to another view', async () => {
    const { page } = app;
    await scrollTo(page, 400);
    await expect.poll(() => scrollTop(page)).toBe(400);

    await openView(page, 'tasks');
    await expect(page.locator('[data-view="tasks"]')).toBeVisible();
    await openChats(page);

    await expect.poll(() => scrollTop(page)).toBe(400);
    await expect(page.getByTestId('sessions-row').first()).toBeVisible();
  });

  test('a hovered row keeps its title readable at the narrowest panel', async () => {
    const { page } = app;
    await scrollTo(page, 0);
    // Rows as narrow as a nested fork's in the narrowest panel (264px).
    const wrapper = page.locator('[data-slot="sidebar-wrapper"]').first();
    await wrapper.evaluate((el) => el.style.setProperty('--sidebar-width', '240px'));
    const row = sessionsSidebar(page).row(
      (await page.getByTestId('sessions-row').first().getAttribute('data-chat-id'))!,
    );

    await row.hover();
    await expect(row.getByTestId('sessions-row-action-archive')).toBeVisible();
    await expect(row.getByTestId('sessions-row-action-tags')).toBeHidden();
    await expect
      .poll(async () => (await row.getByTestId('sessions-row-title').boundingBox())!.width)
      .toBeGreaterThan(80);
    // The value is off screen, not gone: it is still in the row's name.
    expect((await row.getByTestId('sessions-row-status').boundingBox())!.width).toBeLessThanOrEqual(1);
    await expect(row.getByTestId('sessions-row-status')).toContainText(/\w/);

    await page.mouse.move(0, 0);
    await expect
      .poll(async () => (await row.getByTestId('sessions-row-status').boundingBox())!.width)
      .toBeGreaterThan(10);
    await wrapper.evaluate((el) => el.style.removeProperty('--sidebar-width'));
  });

  test('a menu acts on its own session when the list reorders under it', async () => {
    const { page } = app;
    await scrollTo(page, 0);
    const top = page.getByTestId('sessions-row').first();
    const target = (await top.getAttribute('data-chat-id'))!;
    const row = sessionsSidebar(page).row(target);
    await row.click({ button: 'right' });
    const archive = page.getByTestId('sessions-ctx-archive');
    await expect(archive).toBeVisible();

    // A new session tops its project, so every row below it moves down by one.
    const before = (await row.boundingBox())!.y;
    const { data: chat } = (await (await daemonFetch(`/api/chats/${target}`)).json()) as {
      data: { projectId: string };
    };
    const added = await seedChat(chat.projectId);
    await expect.poll(async () => (await row.boundingBox())!.y).toBeGreaterThan(before);
    await archive.click();

    await expect(row).toHaveCount(0);
    await expect(sessionsSidebar(page).row(added)).toHaveCount(1);
    await expect
      .poll(
        async () => {
          const { data } = (await (await daemonFetch(`/api/chats/${target}`)).json()) as { data: { status: string } };
          return data.status;
        },
        { timeout: 15_000 },
      )
      .toBe('archived');
  });
});

test.describe('§sessions-list Hover card', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let parent: string;
  let child: string;

  test.beforeAll(async () => {
    let lineage: Record<string, unknown> = {};
    app = await launchTauriApp({
      // No repository here has a PR, so what the daemon says of the child gets one, and a parent.
      beforeNavigate: async (page) => {
        const lend = (chat?: Record<string, unknown>) => chat && chat['id'] === child && Object.assign(chat, lineage);
        await page.route(/\/api\/chats(\?.*)?$/, async (route) => {
          if (route.request().method() !== 'GET') return route.continue();
          const response = await fetchRoute(route);
          const body = (await response.json()) as { data: Record<string, unknown>[] };
          body.data.forEach(lend);
          return route.fulfill({ response, json: body });
        });
        await page.routeWebSocket(`ws://127.0.0.1:${DAEMON_PORT}/`, (ws) => {
          assertOwnDaemon();
          const server = ws.connectToServer();
          server.onMessage((message) => {
            const event = JSON.parse(String(message)) as { chat?: Record<string, unknown> };
            lend(event.chat);
            ws.send(JSON.stringify(event));
          });
        });
      },
    });
    project = await createTauriProject(app.page);
    parent = await createTauriChat(app.page, project.projectId);
    child = await createTauriChat(app.page, project.projectId);
    lineage = {
      parentChatId: parent,
      detectedPrs: [{ url: 'https://example.com/1', owner: 'o', repo: 'r', number: 42, source: 'created' }],
    };
    await app.page.reload();
    await waitConnected(app.page);
  });

  test.afterAll(async () => {
    // A list refetch can be mid-route when the page goes.
    await app.page.unrouteAll({ behavior: 'ignoreErrors' });
    await closeTauriApp(app);
    cleanupTauriProject(project);
  });

  /** Selects the child, so opening the parent is a visible change. */
  async function selectChild(page: Page) {
    const row = sessionsSidebar(page).row(child);
    // On the title: the middle of a nested row is where its Pin appears on hover.
    await row.click({ position: { x: 40, y: 14 } });
    await expect(row).toHaveAttribute('data-active', 'true');
    await page.mouse.move(0, 0);
    await expect(page.getByTestId('sessions-meta-card')).toHaveCount(0);
    return row;
  }

  test('the parent link is readable and 24px tall', async () => {
    const { page } = app;
    const row = await selectChild(page);
    await row.hover();
    const link = page.getByTestId('sessions-meta-card-open-parent');
    await expect(link).toBeVisible();
    await expect.poll(async () => (await link.boundingBox())!.height).toBe(24);
    const [ink, body] = await link.evaluate((el) => [
      getComputedStyle(el).color,
      getComputedStyle(el.closest('[data-slot="hover-card-content"]')!).color,
    ]);
    expect(ink).toBe(body);
    await page.mouse.move(0, 0);
  });

  test('a diagonal move reaches the link; using it closes the card until the next hover', async () => {
    const { page } = app;
    const row = await selectChild(page);
    const box = (await row.boundingBox())!;
    await page.mouse.move(box.x + 60, box.y + box.height - 4);
    const link = page.getByTestId('sessions-meta-card-open-parent');
    await expect(link).toBeVisible();
    // Settled, so the aim is where the link ends up.
    await link.evaluate((el) =>
      Promise.all(
        el
          .closest('[data-slot="hover-card-content"]')!
          .getAnimations()
          .map((a) => a.finished),
      ),
    );
    const to = (await link.boundingBox())!;
    const from = { x: box.x + 60, y: box.y + box.height - 4 };
    const target = { x: to.x + 20, y: to.y + to.height / 2 };
    // About 600ms: ten times Radix's close delay.
    for (let step = 1; step <= 24; step++) {
      await page.mouse.move(from.x + ((target.x - from.x) * step) / 24, from.y + ((target.y - from.y) * step) / 24);
      await page.waitForTimeout(25);
    }
    await expect(link).toBeVisible();
    await page.mouse.click(target.x, target.y);

    await expect(sessionsSidebar(page).row(parent)).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('sessions-meta-card-open-parent')).toHaveCount(0);

    await page.mouse.move(box.x + 60, box.y + box.height / 2);
    await expect(link).toBeVisible();
    await page.mouse.move(0, 0);
  });

  test('the keyboard reaches every link in the card and comes back out', async () => {
    const { page } = app;
    const row = await selectChild(page);
    const trigger = row.locator('[data-sidebar="menu-button"]');
    await trigger.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(trigger).toBeFocused();
    const link = page.getByTestId('sessions-meta-card-open-parent');
    await expect(link).toBeVisible();

    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expect(link).not.toHaveCSS('outline-style', 'none');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('sessions-meta-card-pr').getByRole('link')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(link).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(sessionsSidebar(page).row(parent)).toHaveAttribute('data-active', 'true');
    await expect(link).toHaveCount(0);
  });
});

test.describe('§sessions-list A day later', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({
      beforeNavigate: async (page) => {
        await page.clock.install();
        await page.clock.resume();
      },
    });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId);
  });

  test.afterAll(async () => {
    await closeTauriApp(app);
    cleanupTauriProject(project);
  });

  test('a row’s age moves on by itself', async () => {
    const { page } = app;
    const age = page.getByTestId('sessions-row-relative-time');
    await expect(age).toHaveText('now');
    await page.clock.fastForward('24:00:00');
    await expect(age).toHaveText('1d', { timeout: 45_000 });
  });
});
