import { sendMessage, waitForIdle } from '../../../../../packages/e2e/helpers/tauri/wait.js';
import { parkPointer } from '../../seed.mts';
import type { CaptureArea, CaptureContext, CaptureState } from '../../types.mts';
import { before, seed } from './composer-fixtures.mts';

type Page = CaptureContext['page'];

async function ask(ctx: CaptureContext) {
  await seed(ctx);
  await sendMessage(ctx.page, 'Ask me how to ship this');
  await ctx.page.getByTestId('chat-question-gate').waitFor();
}
async function choose(page: Page, multi: boolean) {
  await page.locator('[data-testid^="chat-question-option-0-"]').first().click();
  if (multi) {
    for (const id of ['next', 'option-1-Staging', 'option-1-Production'])
      await page.getByTestId('chat-question-' + id).click();
  }
  await parkPointer(page);
}
function display(id: string, caption: string, show: (p: Page) => Promise<void>): CaptureState {
  return { id, caption, crop: 'chat-question-gate', pad: 16, setup: ({ page }) => show(page) };
}
export function addQuestions(area: CaptureArea, answered: boolean) {
  const board = answered ? 'Chat-Thread-Questions' : 'Chat-Composer-Questions';
  area.boards.push({
    file: board,
    width: 3072,
    title: answered ? 'Chat · answered questions' : 'Chat · questions from the agent',
  });
  for (const multi of [false, true]) {
    const id = multi ? 'multiple' : 'single';
    const caption = multi ? 'Multiple answers' : 'One answer';
    const states: CaptureState[] = answered
      ? [
          {
            id,
            caption,
            setup: async ({ page }) => {
              await choose(page, multi);
              await page.getByTestId('chat-question-submit').click();
              await waitForIdle(page);
              await parkPointer(page);
            },
          },
        ]
      : [display(id, caption, (p) => choose(p, multi))];
    if (!answered && !multi)
      states.push(
        display('other', 'Write an answer', (p) =>
          p.getByTestId('chat-question-other-input-0').fill('Review the release notes first'),
        ),
      );
    if (answered && multi)
      states.push({
        id: 'selected',
        caption: 'Multiple selections',
        setup: ({ page }) => page.getByTestId('chat-ask-next').click(),
      });
    if (!answered && multi)
      states.push(display('back', 'Return to the first question', (p) => p.getByTestId('chat-question-back').click()));
    area.groups.push({
      board,
      launch: { recordingKey: multi ? 'ask-question-multi' : 'ask-question' },
      before,
      seed: ask,
      states,
    });
  }
}
