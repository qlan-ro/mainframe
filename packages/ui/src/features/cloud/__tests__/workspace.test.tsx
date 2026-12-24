import { useProjectKnowledge } from '../project-knowledge';
import { act, render, renderHook, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CloudWorkspaceUpdate } from '@qlan-ro/mainframe-client-core/api/cloud-workspace';
import { createMockCloudApi, jamesMember, ownerProject, workspaceAnswer } from '../../cloud-team/__tests__/fixtures';
import { useCloudAccount, type Account } from '../account';
import { linkedCopy } from '../linked-copy';
import { openSharedHome } from '../shared-home';
import { CloudSync, bindLocalProject, refreshCloud, useSharedWork } from '../workspace';
import { turnContextBytes } from '@qlan-ro/mainframe-client-core';
import { TURN_CONTEXT_MAX_BYTES } from '@qlan-ro/mainframe-types';
import { createNamedProject } from '@/lib/api/projects';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

vi.mock('@/lib/api/projects', () => ({ createNamedProject: vi.fn() }));
vi.mock('@/store/projects', () => ({
  reloadProjects: vi.fn(),
  useProjectsStore: { getState: () => ({ listed: true, projects: [{ id: 'p1' }, { id: 'p2' }] }) },
}));
const here = { port: 41001, switchToWorker: vi.fn() };
const other = { ...ownerProject, id: 'other', membershipId: 'other-id' };
const initial = workspaceAnswer({ projects: [ownerProject, other] });
function setup() {
  const api = createMockCloudApi({ workspace: vi.fn().mockResolvedValue(initial) });
  const account: Account = { api, profile: jamesMember, signal: new AbortController().signal, transport: vi.fn() };
  useCloudAccount.setState({ account });
  bindLocalProject(account, ownerProject, 'p1');
  bindLocalProject(account, other, 'p2');
  render(<CloudSync />);
  return account;
}
afterEach(() => {
  cleanup();
  useCloudAccount.setState({ account: null });
  localStorage.clear();
  vi.clearAllMocks();
});

it('a late refresh cannot bring back a project after access ends', async () => {
  const account = setup();
  const { result } = renderHook(() => useSharedWork('p1'));
  await waitFor(() => expect(result.current?.project).toEqual(ownerProject));
  let finish!: (snapshot: CloudWorkspaceUpdate) => void;
  vi.mocked(account.api.workspace)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce({ ...initial, projects: [] });
  const late = refreshCloud();
  await act(refreshCloud);
  await act(async () => {
    finish(initial);
    await late;
  });
  expect(result.current?.project).toBeUndefined();
  await expect(openSharedHome(account, { ...ownerProject, membershipId: 'former' }, here)).rejects.toThrow(
    'access changed',
  );
  expect(createNamedProject).not.toHaveBeenCalled();
});

it('knows the copy on another worker by the membership a person holds now', async () => {
  localStorage.clear();
  const seat = (membershipId: string) =>
    `mf:project-link:${JSON.stringify(['local', jamesMember.id, ownerProject.id, membershipId])}`;
  localStorage.setItem(seat('former'), 'p1');
  const account = setup();
  bindLocalProject(account, ownerProject, 'p1-studio', 'studio');
  const { result } = renderHook(() => useSharedWork('p1'));
  await waitFor(() => expect(result.current?.project).toEqual(ownerProject));
  expect(linkedCopy('studio', { workerId: 'local', projectId: 'p1' })).toBe('p1-studio');
});

it('opening an assignment targets only its membership and does not attach a similarly named project', async () => {
  const account = setup();
  const { result, rerender } = renderHook((id) => useSharedWork(id), { initialProps: 'p1' });
  await waitFor(() => expect(result.current?.project).toEqual(ownerProject));
  await act(async () => {
    expect(await openSharedHome(account, ownerProject, here, 'issue-one')).toBe('p1');
  });
  expect(result.current?.openIssue).toBe('issue-one');
  rerender('p2');
  expect(result.current?.project).toEqual(other);
  expect(result.current?.openIssue).toBeUndefined();
  act(() => useCloudAccount.setState({ account: null }));
  expect(result.current).toBeNull();
});

it('receives new instructions on sync and forgets them when membership ends', async () => {
  const account = setup();
  const rule = { instructions: 'Use titles', revision: 1, entries: [] };
  vi.mocked(account.transport).mockResolvedValue({ status: 200, body: { data: rule } });
  const { result } = renderHook(() => useProjectKnowledge(useSharedWork('p1')));
  await waitFor(() => expect(result.current?.value).toEqual(rule));
  const latest = { ...rule, instructions: 'Use issue numbers', revision: 2 };
  vi.mocked(account.transport).mockResolvedValue({ status: 200, body: { data: latest } });
  vi.mocked(account.api.workspace)
    .mockResolvedValueOnce({ ...initial, projects: [{ ...ownerProject }] })
    .mockResolvedValueOnce({ ...initial, projects: [] });
  await act(refreshCloud);
  await waitFor(() => expect(result.current?.value).toEqual(latest));
  await act(refreshCloud);
  expect(result.current).toBeNull();
});

it('a knowledge command publishes only the one requested line and deduplicates a retry', async () => {
  const account = setup();
  const { result } = renderHook(() => useSharedWork('p1'));
  await waitFor(() => expect(result.current?.project).toEqual(ownerProject));
  const transport = vi.mocked(account.transport);
  const requests: unknown[] = [];
  transport.mockImplementation(async (request) => {
    if (request.method === 'POST') {
      requests.push(request.body);
      if (requests.length === 1) throw new Error('connection lost');
    }
    return { status: 200, body: { data: { entries: [], revision: 0, instructions: '' } } };
  });
  const { saveKnowledgeCommand } = await import('../../projects/knowledge-command');
  const clear = vi.fn();
  const submit = () => saveKnowledgeCommand('p1', 'Save to project knowledge: Use navy.', true, clear);
  await submit();
  expect(clear).not.toHaveBeenCalled();
  await Promise.all([submit(), submit()]);
  expect(requests).toEqual(Array(2).fill({ text: 'Use navy.', requestId: expect.any(String) }));
  expect(requests[1]).toEqual(requests[0]);
  expect(clear).toHaveBeenCalledOnce();
});

it('uses only this member’s current rules and private notes and drops a late response on sign-out', async () => {
  const { getTurnContext } = await import('../../projects/turn-context');
  const { memoryKey } = await import('../../projects/PrivateMemory');
  const { writeGlobalMemory } = await import('../../my-work/my-work-storage');
  const account = setup();
  const { result } = renderHook(() => useSharedWork('p1'));
  await waitFor(() => expect(result.current?.project).toEqual(ownerProject));
  writeGlobalMemory(jamesMember.id, 'Metric');
  localStorage.setItem(memoryKey(jamesMember.id, 'p1'), 'One paragraph');
  localStorage.setItem(memoryKey(jamesMember.id, 'p2'), 'Unrelated');
  const rule = { instructions: 'Use titles', revision: 1, entries: [{ text: 'Blue' }] };
  const response = { status: 200, body: { data: rule } };
  vi.mocked(account.transport).mockResolvedValue(response);
  const chat = { id: 'a', projectId: 'p1', noProject: false, temporary: false };
  expect(await getTurnContext('a', chat)).toEqual({
    projectInstructions: 'Use titles',
    projectKnowledge: ['Blue'],
    globalMemory: 'Metric',
    projectMemory: 'One paragraph',
  });
  expect(await getTurnContext('b', chat)).toBeUndefined();
  expect(await getTurnContext('a', { ...chat, automationRunId: 'run' })).toBeUndefined();
  vi.mocked(account.transport).mockImplementationOnce(async () => {
    act(() => useCloudAccount.setState({ account: null }));
    return response;
  });
  await expect(getTurnContext('a', chat)).rejects.toThrow(/changed/);
  expect(await getTurnContext('a', chat)).toBeUndefined();
});

it('keeps this person’s own notes and memory applying to their bots once the project is shared', async () => {
  const { getTurnContext } = await import('../../projects/turn-context');
  const { keepOwnNotes } = await import('../../projects/knowledge-command');
  const { keepOwnMemory, memoryKey } = await import('../../projects/PrivateMemory');
  const notes = (accountId: string | null) =>
    'mf:local-knowledge:' + JSON.stringify([accountId, getActiveDaemon().id, 'p1']);
  localStorage.setItem(notes(null), '["Written signed out"]');
  localStorage.setItem(notes(jamesMember.id), '["Launch in March"]');
  localStorage.setItem(memoryKey(null, 'p1'), 'One paragraph');
  const account = setup();
  const { result } = renderHook(() => useSharedWork('p1'));
  await waitFor(() => expect(result.current?.project).toEqual(ownerProject));
  keepOwnNotes('p1');
  keepOwnMemory(jamesMember.id, 'p1');
  const none = { instructions: '', revision: 0, entries: [{ text: 'Blue' }] };
  vi.mocked(account.transport).mockResolvedValue({ status: 200, body: { data: none } });
  const chat = { id: 'a', projectId: 'p1', noProject: false, temporary: false };
  expect(await getTurnContext('a', chat)).toEqual({
    projectInstructions: '',
    projectKnowledge: ['Blue', 'Launch in March', 'Written signed out'],
    projectMemory: 'One paragraph',
  });
  const full = { ...none, entries: [{ text: 'a'.repeat(TURN_CONTEXT_MAX_BYTES - 20) }] };
  vi.mocked(account.transport).mockResolvedValue({ status: 200, body: { data: full } });
  expect((await getTurnContext('a', chat))?.projectKnowledge).toHaveLength(1);
});

it('a Cloud outage cannot block an unrelated local project or send stale team instructions', async () => {
  const { getTurnContext } = await import('../../projects/turn-context');
  const account = setup();
  vi.mocked(account.api.workspace).mockRejectedValue(new Error('offline'));
  await act(refreshCloud);
  const chat = { id: 'a', projectId: 'local-only', noProject: false, temporary: false };
  expect(await getTurnContext('a', chat)).toBeUndefined();
  await expect(getTurnContext('a', { ...chat, projectId: 'p1' })).rejects.toThrow(/project access/);
});

it('sends within the limit whatever was saved before, and says once what is cut short', async () => {
  const { getTurnContext, questionContext } = await import('../../projects/turn-context');
  const { memoryKey } = await import('../../projects/PrivateMemory');
  const { writeGlobalMemory } = await import('../../my-work/my-work-storage');
  const { mfToast } = await import('@/lib/toast');
  const warning = vi.spyOn(mfToast, 'warning');
  const account = setup();
  const { result } = renderHook(() => useSharedWork('p1'));
  await waitFor(() => expect(result.current?.project).toEqual(ownerProject));
  const instructions = '指'.repeat(8000);
  const entries = Array.from({ length: 32 }, (_, n) => ({ text: `${n} ${'字'.repeat(497)}` }));
  vi.mocked(account.transport).mockResolvedValue({
    status: 200,
    body: { data: { instructions, revision: 1, entries } },
  });
  writeGlobalMemory(jamesMember.id, 'I like metric units. '.repeat(3000));
  localStorage.setItem(memoryKey(jamesMember.id, 'p1'), 'One paragraph');
  const chat = { id: 'a', projectId: 'p1', noProject: false, temporary: false };
  const context = (await getTurnContext('a', chat))!;
  expect(turnContextBytes(context)).toBeLessThanOrEqual(TURN_CONTEXT_MAX_BYTES);
  expect(context.projectMemory).toBe('One paragraph');
  expect(context.projectKnowledge!.slice(-1)[0]).toBe(entries[31]!.text);
  expect(context.globalMemory).toMatch(/^I like metric units\..*(I|like|metric|units\.)$/);
  await getTurnContext('a', chat);
  expect(warning).toHaveBeenCalledTimes(1);
  expect(warning.mock.calls[0]![1]?.description).toContain('project instructions, project knowledge and Home memory');

  writeGlobalMemory(jamesMember.id, 'Metric');
  await getTurnContext('a', chat);
  expect(warning).toHaveBeenCalledTimes(2);

  const question = await questionContext({ workerId: getActiveDaemon().id, projectId: 'p1' });
  expect(turnContextBytes(question)).toBeLessThanOrEqual(TURN_CONTEXT_MAX_BYTES);
  expect(question.projectKnowledge!.slice(-1)[0]).toBe(entries[31]!.text);
});
