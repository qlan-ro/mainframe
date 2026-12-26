/** Enter and Tab in the `@` list before the file search for the typed text has answered, in both fields. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Harness, settle } from './composer-field-harness';
import { act, render, screen, waitFor } from '@testing-library/react';
import { getSessionFiles, searchFiles, type FileResult } from '@/lib/api/files';
import { FIELD_MODES, fieldText, findField, pressKey, setFieldMode, typeInto } from './composer-field-driver';

const onNew = vi.fn();
const SESSION = 'composer-mention-session-chat-9';

/** Types `text` while its file search is still running. */
async function typeWhileSearching(text: string, running = false) {
  let found!: (files: FileResult[]) => void;
  let fail!: (reason: Error) => void;
  vi.mocked(searchFiles).mockReturnValue(new Promise((resolve, reject) => ([found, fail] = [resolve, reject])));
  render(<Harness running={running} onNew={onNew} />);
  const field = await findField();
  act(() => field.focus());
  typeInto(field, text);
  await settle();
  return {
    field,
    answer: (...paths: string[]) =>
      act(async () => found(paths.map((path) => ({ name: path, path, type: 'file', exact: false })))),
    fail: () => act(async () => fail(new Error('offline'))),
  };
}

describe.each(FIELD_MODES)('the @ list while its file search runs (%s)', (mode) => {
  beforeEach(() => {
    onNew.mockClear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setFieldMode(mode);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.mocked(searchFiles).mockResolvedValue([]);
    setFieldMode('textarea');
  });

  it('offers session files before sessions and skips headings on Enter', async () => {
    vi.mocked(getSessionFiles).mockResolvedValueOnce([{ path: 'src/widget.ts', status: 'modified' }]);
    render(<Harness />);
    const field = await findField();
    act(() => field.focus());
    typeInto(field, '@');
    await screen.findByText('Files in this session');
    expect(screen.getByText('Sessions')).toBeVisible();
    expect(screen.getByText('widget.ts')).toBeVisible();
    expect(screen.getByText('src')).toBeVisible();
    pressKey(field, 'Enter');
    await waitFor(() => expect(fieldText(field)).toBe('@src/widget.ts '));
  });

  it.each([
    { key: 'Enter', running: false },
    { key: 'Enter', running: true },
    { key: 'Tab', running: false },
  ])('$key waits while there is no row, mid-run $running', async ({ key, running }) => {
    const { field, answer } = await typeWhileSearching('@compos', running);
    expect(pressKey(field, key).defaultPrevented).toBe(true);
    await settle();
    expect(onNew).not.toHaveBeenCalled();
    expect(fieldText(field)).toBe('@compos');

    await answer('src/found.ts');
    await screen.findByTestId('composer-file-item-src/found.ts');
    pressKey(field, key);
    await waitFor(() => expect(fieldText(field)).toBe('@src/found.ts '));
    expect(onNew).not.toHaveBeenCalled();
  });

  it('picks the visible row at once', async () => {
    const { field } = await typeWhileSearching('@fix');
    expect(screen.getByTestId(SESSION)).toHaveAttribute('data-highlighted');
    pressKey(field, 'Enter');
    await waitFor(() => expect(fieldText(field)).toBe('@Fix login bug '));
    expect(onNew).not.toHaveBeenCalled();
  });

  it.each<[string, (search: Awaited<ReturnType<typeof typeWhileSearching>>) => unknown]>([
    ['finds nothing', ({ answer }) => answer()],
    ['fails', ({ fail }) => fail()],
    ['has not answered for a while', () => vi.setSystemTime(Date.now() + 6000)],
    ['is dismissed with Escape', ({ field }) => pressKey(field, 'Escape')],
  ])('Enter sends the text once the search %s', async (_end, finish) => {
    const search = await typeWhileSearching('@compos');
    pressKey(search.field, 'Enter');
    await settle();
    expect(onNew).not.toHaveBeenCalled();

    await finish(search);
    pressKey(search.field, 'Enter');
    await waitFor(() => expect(onNew).toHaveBeenCalledOnce());
  });
});
