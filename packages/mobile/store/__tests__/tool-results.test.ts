import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/api', () => ({ getToolResultContent: vi.fn() }));

import { getToolResultContent } from '../../lib/api';
import { useToolResultsStore } from '../tool-results';

const fetchFull = vi.mocked(getToolResultContent);

beforeEach(() => {
  fetchFull.mockReset();
  useToolResultsStore.setState({ contents: {}, status: {} });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('tool result store', () => {
  it('keeps the fetched output until the card collapses it', async () => {
    fetchFull.mockResolvedValue('full text');

    await useToolResultsStore.getState().expand('chat_1', 'tool_1');
    expect(useToolResultsStore.getState().contents).toEqual({ 'chat_1:tool_1': 'full text' });
    expect(useToolResultsStore.getState().status).toEqual({});

    useToolResultsStore.getState().collapse('chat_1', 'tool_1');
    expect(useToolResultsStore.getState().contents).toEqual({});
  });

  it('reports a failed fetch and allows a retry', async () => {
    fetchFull.mockRejectedValueOnce(new Error('HTTP 404')).mockResolvedValueOnce('back');

    await useToolResultsStore.getState().expand('chat_1', 'tool_1');
    expect(useToolResultsStore.getState().status['chat_1:tool_1']).toBe('error');

    await useToolResultsStore.getState().expand('chat_1', 'tool_1');
    expect(useToolResultsStore.getState().contents['chat_1:tool_1']).toBe('back');
  });

  it('ignores a second request while one is loading', async () => {
    let resolve!: (value: string) => void;
    fetchFull.mockReturnValue(new Promise<string>((done) => (resolve = done)));

    const first = useToolResultsStore.getState().expand('chat_1', 'tool_1');
    void useToolResultsStore.getState().expand('chat_1', 'tool_1');
    expect(useToolResultsStore.getState().status['chat_1:tool_1']).toBe('loading');
    resolve('done');
    await first;

    expect(fetchFull).toHaveBeenCalledTimes(1);
  });

  it('keeps only the 24 most recent outputs', async () => {
    fetchFull.mockImplementation(async (_chat, tool) => `out ${tool}`);
    for (let index = 0; index < 26; index++) await useToolResultsStore.getState().expand('chat_1', `t${index}`);

    const keys = Object.keys(useToolResultsStore.getState().contents);
    expect(keys).toHaveLength(24);
    expect(keys[0]).toBe('chat_1:t2');
    expect(keys.at(-1)).toBe('chat_1:t25');
  });
});
