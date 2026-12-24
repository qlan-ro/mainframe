import { describe, expect, it } from 'vitest';
import { resolveDraftLinks } from '../draft-links';

const MAC = 'local';
const SERVER = 'ssh:server';
const LAPTOP = 'remote:laptop';
const TEAM = 'workspace:northwind';

const bind = (originWorkerId: string, originProjectId: string, workerId: string, workerProjectId: string) => ({
  originWorkerId,
  originProjectId,
  workerId,
  workerProjectId,
});
const everyonePaired = () => true;

describe('resolveDraftLinks', () => {
  it.each([
    {
      name: 'forward Run on binding from This Mac',
      bindings: [bind(MAC, 'p-mac', SERVER, 'p-srv')],
      active: MAC,
      expected: [{ workerId: SERVER, projectId: 'p-srv' }],
    },
    {
      name: 'reverse binding: started on the server, run on This Mac',
      bindings: [bind(SERVER, 'p-srv', MAC, 'p-mac')],
      active: MAC,
      expected: [{ workerId: SERVER, projectId: 'p-srv' }],
    },
    {
      name: 'another personal worker reaches the server through one This Mac project',
      bindings: [bind(LAPTOP, 'p-lap', MAC, 'p-mac'), bind(SERVER, 'p-srv', MAC, 'p-mac')],
      active: LAPTOP,
      projectId: 'p-lap',
      expected: [
        { workerId: MAC, projectId: 'p-mac' },
        { workerId: SERVER, projectId: 'p-srv' },
      ],
    },
    {
      name: 'two This Mac projects make the hop and This Mac ambiguous',
      bindings: [
        bind(LAPTOP, 'p-lap', MAC, 'p-mac'),
        bind(MAC, 'p-mac2', LAPTOP, 'p-lap'),
        bind(SERVER, 'p-srv', MAC, 'p-mac'),
      ],
      active: LAPTOP,
      projectId: 'p-lap',
      expected: [],
    },
    {
      name: 'a worker reached as two different projects is left out',
      bindings: [bind(MAC, 'p-mac', SERVER, 'p-srv'), bind(SERVER, 'p-other', MAC, 'p-mac')],
      active: MAC,
      expected: [],
    },
    {
      name: 'project workers never appear',
      bindings: [bind(MAC, 'p-mac', TEAM, 'p-team'), bind(TEAM, 'p-team', MAC, 'p-mac')],
      active: MAC,
      expected: [],
    },
    {
      name: 'nothing is offered while a project worker is active',
      bindings: [bind(TEAM, 'p-team', SERVER, 'p-srv')],
      active: TEAM,
      projectId: 'p-team',
      expected: [],
    },
    {
      name: 'bindings of another project are ignored',
      bindings: [bind(MAC, 'p-elsewhere', SERVER, 'p-srv')],
      active: MAC,
      expected: [],
    },
  ])('$name', ({ bindings, active, projectId = 'p-mac', expected }) => {
    expect(resolveDraftLinks(bindings, active, projectId, everyonePaired)).toEqual(expected);
  });

  it('leaves out a worker that is no longer paired', () => {
    const bindings = [bind(MAC, 'p-mac', SERVER, 'p-srv')];
    expect(resolveDraftLinks(bindings, MAC, 'p-mac', (id) => id !== SERVER)).toEqual([]);
  });
});
