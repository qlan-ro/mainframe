import { describe, it, expect } from 'vitest';
import { installSkills, SkillsCliError } from '../skills-cli';
import { reply, withLocalDaemon } from './route-harness';

withLocalDaemon();

describe('skills-cli failures', () => {
  it.each([
    [
      'a CLI failure carries its tail and exit code',
      502,
      { error: 'exited with status 1', tail: 'error: boom', exitCode: 1 },
      { message: 'exited with status 1', tail: 'error: boom', exitCode: 1 },
    ],
    [
      'a spawn failure keeps a null exit code',
      502,
      { error: 'timed out', tail: 'installing…', exitCode: null },
      { message: 'timed out', exitCode: null },
    ],
    [
      "a 409 carries the daemon's refusal sentence",
      409,
      { error: 'A skills operation is already running for this project' },
      { message: 'A skills operation is already running for this project' },
    ],
    [
      'a 400 carries the validation sentence',
      400,
      { error: 'Skill name must not start with -' },
      { message: 'Skill name must not start with -' },
    ],
  ])('%s', async (_what, status, body, expected) => {
    reply({ success: false, ...body }, status);
    const failure = installSkills('proj-1', 'owner/repo', ['a'], 'project');
    await expect(failure).rejects.toBeInstanceOf(SkillsCliError);
    await expect(failure).rejects.toMatchObject(expected);
  });
});
