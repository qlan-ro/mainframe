import { expect, type Locator, type Page } from '@playwright/test';
import { test, markdown, openEmbed, seedTranscript } from './embed-fixture.js';

async function withinPhone(locator: Locator, page: Page, minHeight = 1, minWidth = 1) {
  await expect(locator).toBeVisible();
  const bounds = (await locator.boundingBox())!;
  expect(bounds.height).toBeGreaterThanOrEqual(minHeight);
  expect(bounds.width).toBeGreaterThanOrEqual(minWidth);
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
}

async function canScrollSideways(locator: Locator, page: Page) {
  await withinPhone(locator, page);
  await expect
    .poll(() =>
      locator.evaluate((element) => {
        element.scrollLeft = element.scrollWidth;
        return element.scrollLeft;
      }),
    )
    .toBeGreaterThan(0);
}

async function revealWork(content: Locator, page: Page) {
  const closed = page.locator('[data-testid^="chat-work-toggle-"][aria-expanded="false"]');
  await expect(content.or(closed).first()).toBeVisible();
  if (!(await content.isVisible())) await closed.tap();
  await expect(content).toBeVisible();
}

test('message actions and links use the native bridge on touch', async ({ page }) => {
  const { events } = await seedTranscript(page);
  const guide = page.getByRole('link', { name: 'Planting guide' });
  await revealWork(guide, page);
  await guide.tap();
  await expect
    .poll(() => events)
    .toContainEqual(expect.objectContaining({ type: 'open-link', url: 'https://example.test/guide' }));
  await expect(page).toHaveURL(/\/transcript\.html$/);

  const actions = page.getByTestId('chat-assistant-message').getByRole('button', { name: 'Message actions' });
  await withinPhone(actions, page, 44, 44);
  await actions.tap();
  await expect
    .poll(() => events)
    .toContainEqual(expect.objectContaining({ type: 'message-actions', chatId: 'garden', markdown }));

  const count = () => events.filter((event) => event.type === 'message-actions').length;
  const session = await page.context().newCDPSession(page);
  await actions.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await actions.boundingBox())!;
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
  });
  await expect.poll(count).toBe(2);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  expect(count()).toBe(2);
});

test('wide markdown and edit diffs scroll inside the transcript', async ({ page }) => {
  await seedTranscript(page);
  const table = page.getByRole('region', { name: 'Table' });
  await revealWork(table, page);
  await canScrollSideways(table, page);
  const frames = page.getByTestId('chat-code-block').locator('[data-slot="code-block-content"]');
  await expect(frames).toHaveAttribute('data-wrap', 'true');
  const wrap = page.getByTestId('chat-code-wrap');
  await withinPhone(wrap, page, 44, 44);
  await wrap.tap();
  await canScrollSideways(frames, page);

  const edit = page.getByTestId('chat-row-garden-edit-toggle');
  await revealWork(edit, page);
  await withinPhone(edit, page, 44, 44);
  await edit.tap();
  const copy = page.getByTestId('chat-edit-diff-copy');
  await withinPhone(copy, page, 44, 44);
  await expect(copy.locator('..')).toHaveCSS('opacity', '1');
  await expect(page.getByTestId('chat-row-open-file-garden-edit')).toBeHidden();
  const diff = page.getByTestId('chat-row-garden-edit-body').locator('[data-slot="code-block-content"]');
  await expect(diff.locator('[data-diff="add"]')).toBeVisible();
  await expect(diff).toHaveAttribute('data-wrap', 'true');
  const diffWrap = page.getByTestId('chat-edit-diff-wrap');
  await withinPhone(diffWrap, page, 44, 44);
  await diffWrap.tap();
  await canScrollSideways(diff, page);
});

test('the permission card fits and sends the selected option', async ({ page }) => {
  const wire = await openEmbed(page);
  wire.permission();
  const reject = page.getByTestId('chat-permission-option-reject-once');
  await withinPhone(page.getByTestId('chat-permission-gate'), page);
  await withinPhone(page.getByTestId('chat-permission-option-allow-once'), page, 44, 44);
  await withinPhone(reject, page, 44, 44);
  await reject.tap();
  await expect
    .poll(() => wire.replies)
    .toContainEqual(
      expect.objectContaining({
        id: 'gate-garden-gate',
        result: expect.objectContaining({ outcome: { outcome: 'selected', optionId: 'reject-once' } }),
      }),
    );
  await expect(page.getByTestId('chat-permission-gate')).toHaveCount(0);
});

test('shared tool rows distinguish denied and stopped calls', async ({ page }) => {
  const wire = await seedTranscript(page);
  wire.update({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'denied-garden-edit',
    title: 'Edit',
    kind: 'edit',
    status: 'failed',
    rawInput: { file_path: '/garden/seedlings.txt' },
    _meta: { '_mainframe.dev': { toolDenied: true } },
  });
  wire.update({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'stopped-garden-edit',
    title: 'Edit',
    kind: 'edit',
    status: 'cancelled',
    rawInput: { file_path: '/garden/harvest.txt' },
  });
  const denied = page.getByTestId('chat-row-denied-garden-edit');
  const stopped = page.getByTestId('chat-row-stopped-garden-edit');
  await revealWork(denied, page);
  await withinPhone(denied, page);
  await withinPhone(stopped, page);
  await expect(denied).toContainText(/denied/i);
  await expect(stopped).toContainText(/stopped/i);
});

test('a running transcript shows and clears retry status', async ({ page }) => {
  const wire = await seedTranscript(page);
  wire.update({ sessionUpdate: 'state_update', state: 'running' });
  wire.retry();
  const status = page.getByText('Reconnecting (2/5)…', { exact: true });
  await withinPhone(status, page);
  wire.update({ sessionUpdate: 'state_update', state: 'idle', stopReason: 'end_turn' });
  await expect(status).toHaveCount(0);
});

test('the second question keeps the description, Other field and wizard buttons within the phone width', async ({
  page,
}) => {
  const wire = await openEmbed(page, page.viewportSize()?.width === 320 ? 1.5 : 1);
  const description = 'Use the raised bed beside the greenhouse where the seedlings get afternoon light.';
  wire.question([
    { question: 'Which planting season?', header: 'Season', options: [{ label: 'Spring' }, { label: 'Autumn' }] },
    {
      question: 'Where should the seedlings go?',
      header: 'Location',
      options: [{ label: 'Raised bed', description }, { label: 'Greenhouse' }],
    },
  ]);
  const gate = page.getByTestId('chat-question-gate');
  await withinPhone(gate.getByTestId('chat-question-skip'), page, 44, 44);
  await page.getByTestId('chat-question-option-0-Spring').tap();
  await page.getByTestId('chat-question-next').tap();
  await withinPhone(gate.getByText(description, { exact: true }), page);
  await withinPhone(gate.getByTestId('chat-question-other-input-1'), page, 44);
  await withinPhone(gate.getByTestId('chat-question-back'), page, 44, 44);
  // Nothing is left to skip after the last question.
  await expect(gate.getByTestId('chat-question-skip')).toHaveCount(0);
  await withinPhone(gate.getByTestId('chat-question-skip-one'), page, 44, 44);
  const submit = gate.getByTestId('chat-question-submit');
  await withinPhone(submit, page, 44, 44);
  await gate.getByTestId('chat-question-option-1-Raised bed').tap();
  await submit.tap();
  // A client that renders forms gets the question as `elicitation/create`, and
  // answers each question's field with the picked choice.
  await expect
    .poll(() => wire.replies.map(({ id, result }) => ({ id, result })))
    .toEqual([
      { id: 'gate-garden-question', result: { action: 'accept', content: { q0: 'Spring', q1: 'Raised bed' } } },
    ]);
  await expect(gate).toHaveCount(0);
});
