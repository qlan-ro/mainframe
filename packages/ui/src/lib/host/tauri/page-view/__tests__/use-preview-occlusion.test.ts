// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { previewIsOccluded } from '../use-preview-occlusion';

const page = new DOMRect(600, 0, 400, 800);

/** jsdom has no layout and no animations, so the test supplies both. */
function openDialog(opacity: string, animations: Animation[]) {
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.style.opacity = opacity;
  dialog.getBoundingClientRect = () => new DOMRect(300, 200, 400, 300);
  dialog.getAnimations = () => animations;
  document.body.append(dialog);
}

afterEach(() => document.body.replaceChildren());

it.each([
  ['on the first frame of its fade', '0', true, [{} as Animation]],
  ['after its fade', '1', true, []],
  ['that stays invisible', '0', false, []],
])('a window %s (opacity %s) covers the page: %s', (_name, opacity, covers, animations) => {
  openDialog(opacity, animations);
  expect(previewIsOccluded(page)).toBe(covers);
});
