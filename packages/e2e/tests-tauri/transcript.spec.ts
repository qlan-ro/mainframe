/**
 * §transcript — Chat transcript rendering: user/assistant message chrome, the
 * thread scroll shell, and in-chat find.
 *
 * Cluster B, spec #11 of docs/plans/2026-07-03-tauri-e2e-test-plan.md.
 *
 * Source read: packages/ui/src/features/chat/{thread/ChatThread,
 * messages/{UserMessage,ReadMoreBubble,MessageActionBar,SystemMessage,
 * MessageTimestamp,MessageTiming,AssistantMessage},
 * parts/{markdown-text,CodeHeader}, find/{FindBar,use-find-hotkey,
 * search-messages,find-in-chat-store}}.tsx plus components/ui/read-more.tsx.
 *
 * Recordings: `thread` (a deliberately-long user turn + a Bash-tool turn —
 * read from fixtures/recordings/thread.0.ndjson) and `chat-status` (reused
 * per the harness convention's "unwired but reusable" list — its second
 * assistant reply is the only committed recording whose text contains fenced
 * code blocks, needed for the CodeHeader copy-button scenario). `messaging`
 * was deliberately NOT reused here — `thread`'s two turns (long text +
 * Bash-tool call w/ a bold/list markdown reply) already cover everything this
 * spec needs from an agent turn, and chat.spec.ts's §messaging describe
 * already asserts the bash-card-appears behavior against that recording;
 * reusing it here would just re-spin a daemon for no new coverage.
 *
 * Testid reference (verified against source):
 *   chat-user-readmore-toggle — the Read more/Show less button. ReadMoreBubble is now a thin
 *     wrapper that passes this id as `testId` into the shared components/ui/read-more.tsx
 *     primitive, which owns the button, its label swap and `aria-expanded`.
 *   chat-message-copy / chat-message-more / chat-message-export — MessageActionBar.
 *     `data-copied` is set by the native ActionBarPrimitive.Copy (asChild → our Button),
 *     not by us — see @assistant-ui/react's ActionBarCopy.
 *   chat-message-timestamp / chat-message-time-detail — the footer's time and its tooltip
 *   chat-code-copy — the fenced Code Block's Copy icon button (named Copy, then Copied)
 *   chat-scroll-to-bottom — ThreadPrimitive.ScrollToBottom (native `disabled` at-bottom state)
 *   find-bar / thread-find-input / thread-find-prev / thread-find-next / thread-find-close
 *   chat-thread-viewport (+ [data-mf-chat-thread]) — the scrollable transcript viewport
 *   chat-user-bubble — the sent user turn's card shell (todo #298 containment probe)
 *
 * The floating selection toolbar (chat-selection-toolbar / -quote / -new-session) is NOT
 * covered here despite once being listed: composer-advanced.spec.ts owns it, because its
 * two actions land in the composer. Kept out rather than duplicated.
 *
 * The `thread` recording now carries three turns: the long-text turn, the Bash-tool
 * turn, and (todo #298) a third short turn whose send is the long-unbreakable-token
 * containment probe below. `thread.1.ndjson` duplicates it for a SECOND chat: the
 * mock adapter keys fixtures by chat index, and the session-switch describe needs
 * both sides of the switch to have a history that survives a re-seed (without it
 * the second chat re-seeds empty and its transcript can't overflow).
 */
import { test, expect, type Page } from '@playwright/test';
import { launchTauriApp, closeTauriApp, type TauriAppFixture } from '../fixtures/app-tauri.js';
import { createTauriProject, createTauriChat, cleanupTauriProject, type TauriProject } from '../helpers/tauri/setup.js';
import { sendMessage, waitForIdle } from '../helpers/tauri/wait.js';
import { sessionsSidebar } from '../helpers/tauri/page-objects.js';
import { openWork, toolRow } from '../helpers/tauri/transcript.js';

/** A single sentence repeated 12x (803 chars) — comfortably over ReadMoreBubble's
 *  600-char CHAR_THRESHOLD, and "deliberately" appears in it exactly 12 times
 *  (verified: no other transcript text in this recording contains the word, and
 *  reasoning/thinking blocks render without `data-text-part` so they're outside
 *  search-messages.ts's walk regardless). */
const LONG_TEXT = Array.from(
  { length: 12 },
  () => 'This is a deliberately long sentence for the read-more clamp test.',
).join(' ');

/** One ~200-char token, a long bare URL, a long absolute path and a long inline-code
 *  span — the four AC cases, all under ReadMoreBubble's 600-char threshold so the
 *  bubble renders UNCLAMPED (a collapsed clamp sets overflow:hidden and would hide
 *  the very spill this measures). */
const UNBREAKABLE = 'A'.repeat(200);
const LINKS = [`https://example.com/${'segment'.repeat(10)}`, 'https://two.test/', 'https://three.test/'];
const OVERFLOW_TEXT = [
  UNBREAKABLE,
  `/Users/dev/${'deeply-nested-directory/'.repeat(4)}file.ts`,
  `\`${'x'.repeat(80)}\``,
  ...LINKS,
].join(' ');

async function scrollViewportToTop(page: Page): Promise<void> {
  await page.getByTestId('chat-thread-viewport').evaluate((el) => {
    el.scrollTop = 0;
  });
}

// Serial in fact, so declared serial. Every describe here builds its transcript
// with sends from its OWN earlier tests, and `beforeAll` re-runs on a retry — so
// an undeclared retry handed the later tests a brand-new EMPTY chat, and each
// failure re-seeded the app empty for every test after it. Declared, a retry
// re-runs the whole block, sends included, and the transcript is there.
test.describe.configure({ mode: 'serial' });

// ─── §11 Transcript — thread turn (long text + Bash tool call) ────────────────

test.describe('§transcript — thread turn', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'thread' });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'default');
    // Copy-button assertions read data-copied / the button's own "Copied" state,
    // both of which only flip once navigator.clipboard.writeText() resolves.
    await app.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('read-more toggle clamps text over 600 characters and expands/collapses on click', async () => {
    const { page } = app;
    await sendMessage(page, LONG_TEXT);
    await waitForIdle(page, 60_000);

    const toggle = page.getByTestId('chat-user-readmore-toggle');
    await toggle.waitFor({ timeout: 10_000 });
    await expect(toggle).toHaveText('Read more');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await toggle.click();
    await expect(toggle).toHaveText('Show less');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await toggle.click();
    await expect(toggle).toHaveText('Read more');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  test('assistant reply renders markdown (bold list) and a Bash row', async () => {
    const { page } = app;
    await sendMessage(page, "Use the Bash tool to run 'ls' and show me the files.");
    await waitForIdle(page, 90_000);

    await openWork(page);
    await expect(toolRow(page, 'Bash').first()).toBeVisible();

    const lastAssistant = page.getByTestId('chat-assistant-message').last();
    await expect(lastAssistant.locator('strong').filter({ hasText: 'CLAUDE.md' })).toBeVisible();
  });

  test('assistant message action bar: copy sets the copied state, More exports Markdown, timestamp renders', async () => {
    const { page } = app;
    const lastAssistant = page.getByTestId('chat-assistant-message').last();

    // The footer shows on hover or keyboard focus, and keeps its height either way.
    await lastAssistant.hover();
    const copyBtn = lastAssistant.getByTestId('chat-message-copy');
    await expect(copyBtn).toBeVisible();
    await expect(copyBtn).not.toHaveAttribute('data-copied', 'true');
    await copyBtn.click();
    await expect(copyBtn).toHaveAttribute('data-copied', 'true', { timeout: 5_000 });

    const moreBtn = lastAssistant.getByTestId('chat-message-more');
    await moreBtn.click();
    const exportItem = page.getByTestId('chat-message-export');
    await expect(exportItem).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), exportItem.click()]);
    expect(download.suggestedFilename()).toMatch(/^message-\d+\.md$/);

    const timestamp = lastAssistant.getByTestId('chat-message-timestamp');
    await expect(timestamp).toBeVisible();
    await expect(timestamp).toHaveText(/^\d{1,2}:\d{2}\s?(AM|PM)$/i);
  });

  test("the time's tooltip has the full date and what the reply took", async () => {
    const { page } = app;
    await page.getByTestId('chat-assistant-message').last().getByTestId('chat-message-timestamp').hover();
    const detail = page.getByTestId('chat-message-time-detail').first();
    await expect(detail).toContainText(String(new Date().getFullYear()));
    // formatTurnDuration: "1s" / "1m 15s" / "2h 15m".
    await expect(detail).toContainText(/Took (\d+s|\d+m \d{2}s|\d+h \d{2}m)/);
  });

  test("the user's own message has a footer, and the conversation opens with its time", async () => {
    const { page } = app;
    const message = page.getByTestId('chat-user-message').last();
    await message.hover();
    await expect(message.getByTestId('chat-message-copy')).toBeVisible();
    await expect(message.getByTestId('chat-message-timestamp')).toBeVisible();
    await scrollViewportToTop(page);
    await expect(page.getByTestId('chat-time-marker').first()).toContainText('Today, ');
    // Back to the tail, where the next test starts: a reader who scrolled up is left there.
    await page.getByTestId('chat-thread-viewport').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
  });

  test('scroll-to-bottom button appears when scrolled up and returns to the tail on click', async () => {
    const { page } = app;
    const scrollBtn = page.getByTestId('chat-scroll-to-bottom');
    // At rest (post-idle autoscroll) the native ScrollToBottom is disabled — already at the tail.
    await expect(scrollBtn).toBeDisabled();

    // Scroll and click as ONE retried unit: the viewport re-anchors to the tail on
    // its own, and it did so between the enabled assertion and the click — leaving
    // the button `disabled:invisible` and the click waiting out the whole test
    // budget. Retrying the gesture rides that out; a button that can never be
    // clicked still fails, here, saying so.
    await expect(async () => {
      await scrollViewportToTop(page);
      await expect(scrollBtn).toBeEnabled({ timeout: 2_000 });
      await scrollBtn.click({ timeout: 2_000 });
    }).toPass({ timeout: 20_000, intervals: [250, 500, 1_000] });
    await expect(scrollBtn).toBeDisabled({ timeout: 5_000 });
    // Corroborate "disabled" with the actual scroll position: within a few px of the tail.
    await expect
      .poll(async () =>
        page.getByTestId('chat-thread-viewport').evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop),
      )
      .toBeLessThan(4);
  });

  test('find-in-chat (⌘F): opens, counts matches, cycles with Enter/Shift+Enter, closes with Escape', async () => {
    const { page } = app;
    // The counted match, the newest one, is cut off behind Read more, so the first Enter shows it.
    await scrollViewportToTop(page);
    await page.keyboard.press('ControlOrMeta+f');

    const findBar = page.getByTestId('find-bar');
    await expect(findBar).toBeVisible({ timeout: 5_000 });
    const input = page.getByTestId('thread-find-input');
    await expect(input).toBeFocused();

    await input.fill('deliberately');
    await expect(findBar).toContainText('12 of 12', { timeout: 3_000 });

    const results = page.getByTestId('chat-find-results');
    await expect(results.locator('button[aria-current=true]')).toContainText('deliberately');
    await input.press('Enter');
    await expect(results).toBeHidden();
    await expect.poll(() => page.getByTestId('chat-thread-viewport').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(findBar).toContainText('12 of 12');

    await input.press('Enter');
    // Exact, since "11 of 12" contains "1 of 12".
    await expect(findBar.getByText('1 of 12', { exact: true })).toBeVisible();

    await input.press('Shift+Enter');
    await expect(findBar).toContainText('12 of 12');

    await input.press('Escape');
    await expect(findBar).toBeHidden();
  });

  test('a long unbreakable token wraps inside the user bubble instead of painting outside it', async () => {
    const { page } = app;
    // Load-bearing: stays under ReadMoreBubble's 600-char threshold, or a collapsed
    // clamp's overflow:hidden would neuter this measurement (see the constant above).
    expect(OVERFLOW_TEXT.length).toBeLessThan(600);

    await sendMessage(page, OVERFLOW_TEXT);
    // `sendMessage` doesn't wait for the new turn to mount, so `.last()` alone could
    // resolve to the PREVIOUS turn's bubble — bind to this turn's content instead.
    const bubble = page.getByTestId('chat-user-bubble').filter({ hasText: UNBREAKABLE });
    await expect(bubble).toBeVisible({ timeout: 10_000 });
    await expect(bubble).toContainText(UNBREAKABLE);

    // `data-clamp` is emitted by components/ui/read-more.tsx whenever the measured text
    // exceeds the threshold — present means a clamp is in play (expanded or not), so its
    // absence is what makes the scrollWidth probe below meaningful.
    const box = await bubble.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      width: el.getBoundingClientRect().width,
      clamped: el.querySelector('[data-clamp]') !== null,
      // The reading column, whose width is the viewer's to drag.
      column: el.closest('[data-testid="chat-transcript"]')!.getBoundingClientRect().width,
    }));
    expect(box.clamped).toBe(false);
    expect(box.width).toBeLessThanOrEqual(box.column * 0.85 + 1);
    // scrollWidth includes content painted past the padding box — this is the
    // containment assertion itself.
    expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth + 1);

    await waitForIdle(page, 60_000);
  });

  // The turn above sent the links.
  test('Tab goes from a link to its Copy, to the next link and on', async () => {
    const { page } = app;
    const bubble = page.getByTestId('chat-user-bubble').filter({ hasText: UNBREAKABLE });
    const copy = page.getByTestId('chat-link-copy-url');
    const link = (url: string) => bubble.locator(`[data-testid="chat-link"][href="${url}"]`);

    await link(LINKS[0]!).focus();
    for (const url of LINKS) {
      await expect(link(url)).toBeFocused();
      await expect(copy).toHaveCount(1);
      await page.keyboard.press('Tab');
      await expect(copy).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(copy).toHaveText('Copied');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
      await page.keyboard.press('Tab');
    }
    // Past the last link: on to what follows it, with no tooltip left behind.
    await expect(copy).toHaveCount(0);
    const onward = await bubble.evaluate((el) => {
      const active = document.activeElement!;
      const follows = el.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING;
      return active !== document.body && !el.contains(active) && Boolean(follows);
    });
    expect(onward).toBe(true);

    await link(LINKS[1]!).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(link(LINKS[0]!)).toBeFocused();
  });
});

// ─── §11 Transcript — fenced code block (reused `chat-status` recording) ──────

test.describe('§transcript — code block', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'chat-status' });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'default');
    await app.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('fenced code block renders a language label and a working copy button', async () => {
    const { page } = app;
    await sendMessage(page, 'Explain what TypeScript generics are in two sentences.');
    await waitForIdle(page, 60_000);
    // Second recorded reply contains three ```typescript fences.
    await sendMessage(
      page,
      'Now explain TypeScript mapped types, conditional types, and template literal types. Be thorough.',
    );
    await waitForIdle(page, 90_000);

    const codeCopy = page.getByTestId('chat-code-copy').first();
    await codeCopy.waitFor({ timeout: 10_000 });
    await expect(page.getByText('typescript', { exact: true }).first()).toBeVisible();

    // Code Block's icon button: its name says Copy, then Copied.
    await expect(codeCopy).toHaveAccessibleName('Copy');
    await codeCopy.click();
    await expect(codeCopy).toHaveAccessibleName('Copied', { timeout: 3_000 });

    const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toContain('type Readonly<T>');
  });
});

// ─── §11 Transcript — compaction pill (compaction) ─────────────────────────────

test.describe('§transcript — compaction pill', () => {
  let app: TauriAppFixture;
  let project: TauriProject;

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'compaction' });
    project = await createTauriProject(app.page);
    await createTauriChat(app.page, project.projectId, 'default');
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('system message renders the compaction pill after a compaction event', async () => {
    const { page } = app;
    await sendMessage(page, 'Summarize our conversation so far and keep going');

    // The recording's onCompactStart/onCompact fire before the next assistant reply — the
    // resulting bare {type:'compaction'} system message sets isCompacted, so CompactionPill
    // renders instead of the plain-text SystemTextPill branch.
    const pill = page.getByTestId('chat-compaction-pill').first();
    await pill.waitFor({ timeout: 45_000 });
    await expect(pill).toContainText('Context compacted');

    await waitForIdle(page, 60_000);
  });
});

// ─── §11 Transcript — scroll position across a session switch ─────────────────

/**
 * The single-thread surface reuses ONE viewport element for every session, so a
 * switch swaps the content under a scroll offset that survives it. assistant-ui's
 * own switch-scroll never fires here (its `threadListItem.switchedTo` subscriber
 * sits inside the per-item subtree; our Viewport is mounted outside it), so the
 * re-pin in `useThreadBottomPin` is the only thing returning a switched-into
 * session to its tail. Regression: reading back in ANY session left every session
 * switched into afterwards parked mid-history.
 *
 * Both transcripts must overflow the viewport — a switch between two short chats
 * cannot tell a working pin from a no-op.
 */
test.describe('§transcript — scroll on session switch', () => {
  let app: TauriAppFixture;
  let project: TauriProject;
  let chatA: string;
  let chatB: string;

  const TAIL_GAP_PX = 4;
  const gapToTail = (page: Page): Promise<number> =>
    page.getByTestId('chat-thread-viewport').evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
  /** A transcript that fits its viewport is at the tail no matter what the pin
   *  does, so each side of the switch has to be proven scrollable first. */
  const overflow = (page: Page): Promise<number> =>
    page.getByTestId('chat-thread-viewport').evaluate((el) => el.scrollHeight - el.clientHeight);

  test.beforeAll(async () => {
    app = await launchTauriApp({ recordingKey: 'thread' });
    project = await createTauriProject(app.page);

    chatA = await createTauriChat(app.page, project.projectId, 'default');
    for (let turn = 0; turn < 3; turn++) {
      await sendMessage(
        app.page,
        `Session A, turn ${turn}. ${'Filler sentence to build transcript height. '.repeat(12)}`,
      );
      await waitForIdle(app.page);
    }

    chatB = await createTauriChat(app.page, project.projectId, 'default');
    for (let turn = 0; turn < 3; turn++) {
      await sendMessage(
        app.page,
        `Session B, turn ${turn}. ${'Filler sentence to build transcript height. '.repeat(12)}`,
      );
      await waitForIdle(app.page);
    }
  });

  test.afterAll(async () => {
    cleanupTauriProject(project);
    await closeTauriApp(app);
  });

  test('switching sessions lands at the tail, even after reading back in the previous one', async () => {
    const { page } = app;
    const sidebar = sessionsSidebar(page);

    await sidebar.open(chatA);
    await expect.poll(() => overflow(page), { timeout: 10_000 }).toBeGreaterThan(200);
    await expect.poll(() => gapToTail(page), { timeout: 10_000 }).toBeLessThan(TAIL_GAP_PX);

    // Read back — the state that used to leak into every later switch.
    await scrollViewportToTop(page);
    await expect.poll(() => gapToTail(page), { timeout: 5_000 }).toBeGreaterThan(100);

    await sidebar.open(chatB);
    await expect.poll(() => overflow(page), { timeout: 10_000 }).toBeGreaterThan(200);
    await expect.poll(() => gapToTail(page), { timeout: 10_000 }).toBeLessThan(TAIL_GAP_PX);

    await sidebar.open(chatA);
    await expect.poll(() => gapToTail(page), { timeout: 10_000 }).toBeLessThan(TAIL_GAP_PX);
  });
});

// ─── §11 Transcript — not reachable in mock mode ───────────────────────────────

test.describe('§transcript — no fixture / not deterministically reachable', () => {
  test.skip('slash-command message renders the pill variant', () => {
    // TODO(recording): the pill only renders when server metadata carries
    // `command.name`, which core's convertUserContent() derives ONLY from a raw
    // transcript text containing a real CLI-echoed `<command-message>…
    // <command-name>…</command-name>` wrapper (see packages/core/src/messages/
    // display-helpers.ts + message-parsing.ts parseCommandMessage). The mock CLI
    // replays canned assistant/tool events positionally and never synthesizes
    // this wrapper for a plain typed "/foo" — no committed recording produces it.
  });

  test.skip('assistant link right-click menu offers Copy link / Open link', () => {
    // TODO(recording): none of the committed fixtures/recordings/*.ndjson assistant
    // replies contain a markdown link (`](http...)`); LinkWithPreview's
    // ContextMenu (chat-link-copy / chat-link-open) needs a recording whose text
    // includes one.
  });

  test.skip('a failed send shows "Failed to send" + Retry', () => {
    // TODO(recording): meta.error (chat-user-message-send-failed / -retry) is only
    // set via the controller's `local.message.failed` action, which fires from
    // exactly one path — an uploadAttachments() rejection inside sendMessage()
    // (see chat-thread-controller.ts). The WS client's own send() never throws by
    // design (DaemonWsClient.send buffers on a closed socket and flushes on
    // reconnect — see lib/daemon/ws-client.ts), so severing the WS connection is
    // NOT a route to this state. Reaching it deterministically would require a
    // composer attachment + a routed network failure on the upload POST, which
    // composer.spec.ts already flags as an unverified flow in this harness
    // (see its skipped "sending a message with attachment gets AI response").
    // Left as a follow-up rather than fabricated here.
  });

  test.skip('a load failure shows the load-error banner with Retry', () => {
    // TODO(fixture): ChatManager.getMessages() (packages/core/src/chat/
    // chat-manager.ts) is deliberately best-effort — it catches any history-load
    // failure (missing/corrupt session file, even an unknown chatId) and resolves
    // to an empty array, so GET /api/chats/:id/messages returns `success:true,
    // data:[]` rather than an HTTP error in every case reachable from a browser
    // e2e test. The only way to trip loadState → 'error' is a live network/daemon
    // failure exactly during the in-flight request, which isn't a clean,
    // deterministic race to script.
  });
});
