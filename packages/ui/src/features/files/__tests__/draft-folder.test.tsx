/** The Files panel and the editor of a session that has not sent its first message, in the folder picked for it. */
import { expect, it } from 'vitest';
import {
  API,
  changed,
  failFirstMessage,
  leaveWorktree,
  NOTES,
  openFile,
  panel,
  pickSecondFolder,
  pickThenUndo,
  pickWorktree,
  REPORT,
  save,
  sendFirstMessage,
  text,
  textOf,
  type,
  watched,
  WEB,
  WORKTREE,
} from './draft-folder-fixture';

const PLACES: [string, string, string, () => Promise<void>][] = [
  ['the first folder', WEB, 'web', async () => {}],
  ['the second folder', API, 'api', pickSecondFolder],
  ['an existing worktree', WORKTREE, 'feature', pickWorktree],
];

it.each(PLACES)('lists, opens, watches and saves the files of %s', async (_place, folder, name, pick) => {
  await pick();
  expect(panel()).toEqual({ names: name, lists: [NOTES, `only-in-${name}.txt`] });
  await openFile(NOTES);
  const path = `${folder}/${NOTES}`;
  expect(text()).toBe(textOf(path));
  expect(watched()).toEqual([path, { projectId: 'p1', chatId: undefined }]);
  type('mine ');
  await save();
  expect(changed()).toEqual({ [path]: `mine ${textOf(path)}` });
});

it.each(PLACES.flatMap((place) => [NOTES, REPORT].map((file) => [file, ...place] as const)))(
  'keeps an edit of %s in %s through the first message, and saves it there',
  async (file, _place, folder, _name, pick) => {
    await pick();
    await openFile(file);
    const path = `${folder}/${file}`;
    type('one ');
    await save();
    expect(changed()).toEqual({ [path]: `one ${textOf(path)}` });

    type('two ');
    await sendFirstMessage();
    expect(text()).toBe(`two one ${textOf(path)}`);
    await save();
    expect(changed()).toEqual({ [path]: `two one ${textOf(path)}` });
  },
);

it.each([
  ['the folder picked since', 'api', () => failFirstMessage().then(pickSecondFolder)],
  ['the folder Undo went back to', 'web', pickThenUndo],
])('starts the session in %s when the first try failed in another', async (_place, name, failThenMove) => {
  await failThenMove();
  await sendFirstMessage();
  expect(panel()).toEqual({ names: name, lists: [NOTES, `only-in-${name}.txt`] });
});

it('never saves an edit into the folder picked after it', async () => {
  const [inApi, inWorktree] = [`${API}/${NOTES}`, `${WORKTREE}/${NOTES}`];
  await pickSecondFolder();
  await openFile(NOTES);
  type('for api ');

  await pickWorktree();
  await openFile(NOTES);
  expect(text()).toBe(textOf(inWorktree));
  type('for worktree ');
  await save();
  expect(changed()).toEqual({ [inWorktree]: `for worktree ${textOf(inWorktree)}` });

  await leaveWorktree();
  await openFile(NOTES);
  expect(text()).toBe(`for api ${textOf(inApi)}`);
  await save();
  expect(changed()).toEqual({
    [inWorktree]: `for worktree ${textOf(inWorktree)}`,
    [inApi]: `for api ${textOf(inApi)}`,
  });
});
