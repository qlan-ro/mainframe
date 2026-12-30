import { expect, it, vi } from 'vitest';
import { NotSentError } from '../../src/not-sent-error';
import { readSharedRules, type SharedAccess } from '../../src/projects/turn-context';

const answer = (instructions: string, texts: string[] = []) => ({
  status: 200,
  body: { data: { instructions, revision: 1, entries: texts.map((text) => ({ text })) } },
});

function shared(membershipId = 'm1') {
  const transport = vi.fn().mockResolvedValue(answer('Use titles', ['Blue']));
  const access: SharedAccess = {
    account: { transport, signal: new AbortController().signal },
    project: { id: 'team', membershipId },
  };
  return { transport, access };
}

it('carries the project’s current instructions and knowledge, and nothing for a private project', async () => {
  const { transport, access } = shared();
  expect(await readSharedRules(() => access)).toEqual({
    projectInstructions: 'Use titles',
    projectKnowledge: ['Blue'],
  });
  expect(transport).toHaveBeenCalledWith({ path: '/v1/projects/team/knowledge', method: 'GET' });
  transport.mockResolvedValue(answer(''));
  expect(await readSharedRules(() => access)).toEqual({ projectInstructions: '' });
  expect(await readSharedRules(() => null)).toEqual({});
});

it.each<[string, () => Promise<unknown>, string]>([
  ['Cloud hasn’t said who has access', () => readSharedRules(() => undefined), 'Wait for Mainframe Cloud'],
  [
    'the rules can’t be read',
    () => {
      const { transport, access } = shared();
      transport.mockRejectedValue(new Error('offline'));
      return readSharedRules(() => access);
    },
    'Couldn’t load the project instructions',
  ],
  [
    'access changed meanwhile',
    () => {
      const seats = [shared().access, null];
      return readSharedRules(() => seats.shift());
    },
    'Project access changed',
  ],
])('holds the message back when %s', async (_, read, reason) => {
  const error = await read().catch((e: unknown) => e);
  expect(error).toBeInstanceOf(NotSentError);
  expect((error as Error).message).toContain(reason);
});
