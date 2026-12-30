import { afterEach, expect, it, vi } from 'vitest';
import { getHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { copyAsFile, fileNameFor, saveToDownloads } from '../take-out';

const { fs } = getHost();
const page = { title: 'Load test, 500 users', ending: '.html', content: () => '<p>2.1</p>' };

afterEach(() => vi.restoreAllMocks());

it.each([
  ['Load test, 500 users', 'Load test, 500 users'],
  ['../../etc/passwd', '-..-etc-passwd'],
  ['..', 'Page'],
  ['  Usage: May/June?\n', 'Usage- May-June-'],
])('names the file of %j so that any file system takes it', (title, name) => {
  expect(fileNameFor(title)).toBe(name);
});

it('cuts a long name between characters, short enough for its ending', () => {
  const name = fileNameFor('📈'.repeat(120));
  expect(new TextEncoder().encode(name).length).toBeLessThan(240);
  expect(name).toMatch(/^(📈)+$/u);
});

it('saves next to a file of the same name, and says which name it took', async () => {
  const save = vi
    .spyOn(fs, 'saveDownload')
    .mockRejectedValueOnce('Saving it to your Downloads folder failed: File exists (os error 17)')
    .mockResolvedValue();
  const told = vi.spyOn(mfToast, 'success');
  await saveToDownloads(page);
  expect(save).toHaveBeenLastCalledWith('Load test, 500 users 2.html', '<p>2.1</p>');
  expect(told).toHaveBeenCalledWith(expect.any(String), { description: 'Load test, 500 users 2.html' });
});

it('gives up at once on any other failure and says why', async () => {
  const save = vi.spyOn(fs, 'saveDownload').mockRejectedValue('No space left on device');
  const told = vi.spyOn(mfToast, 'error');
  await saveToDownloads(page);
  expect(save).toHaveBeenCalledOnce();
  expect(told).toHaveBeenCalledWith('Couldn’t save the file', { description: 'No space left on device' });
});

it('copies the page as a file under its title', async () => {
  const copy = vi.spyOn(fs, 'copyFile').mockResolvedValueOnce().mockRejectedValue('No space left on device');
  const told = vi.spyOn(mfToast, 'success');
  const failed = vi.spyOn(mfToast, 'error');
  await copyAsFile({ ...page, title: 'May/June' });
  expect(copy).toHaveBeenCalledWith('May-June.html', '<p>2.1</p>');
  expect(told).toHaveBeenCalledWith(expect.any(String), { description: 'May-June.html' });
  await copyAsFile(page);
  expect(failed).toHaveBeenCalledWith('Couldn’t copy the file', { description: 'No space left on device' });
});
