import { describe, it, expect, beforeEach, vi } from 'vitest';
import { composerDraftKey, updateDraft, useComposerDrafts } from '../composer-drafts';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../draft-session';
import { useServersStore, type Server } from '../servers';

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => disk.get(key) ?? null,
    setItem: async (key: string, value: string) => void disk.set(key, value),
  },
}));

const server = (id: string): Server => ({ id, label: id, host: '', pairedAt: 0 });
const reset = () => {
  useServersStore.setState({ servers: [server('studio'), server('attic')], activeId: 'studio' });
  useComposerDrafts.setState({ drafts: {}, sending: {} });
  useDraftSessionStore.setState({ projectId: null, draftKey: null, config: {}, chosen: {}, sessions: {} });
};

beforeEach(reset);

describe('DRAFT_CHAT_ID', () => {
  it('is the route id used for an unsaved session', () => {
    expect(DRAFT_CHAT_ID).toBe('new');
  });
});

describe('draft session store', () => {
  it('starts with no project and an empty config', () => {
    const { projectId, config } = useDraftSessionStore.getState();
    expect(projectId).toBeNull();
    expect(config).toEqual({});
  });

  it('init sets the project id and seeds config.adapterId, dropping any prior config', () => {
    useDraftSessionStore.setState({ projectId: 'stale-project', config: { model: 'gpt-5.5', planMode: true } });

    useDraftSessionStore.getState().init('proj-1', 'claude');

    const { projectId, config } = useDraftSessionStore.getState();
    expect(projectId).toBe('proj-1');
    expect(config).toEqual({ adapterId: 'claude' });
  });

  it('update merges a patch into the existing config without dropping prior keys', () => {
    useDraftSessionStore.getState().init('proj-1', 'claude');

    useDraftSessionStore.getState().update({ model: 'gpt-5.5' });
    useDraftSessionStore.getState().update({ effort: 'high' });

    expect(useDraftSessionStore.getState().config).toEqual({
      adapterId: 'claude',
      model: 'gpt-5.5',
      effort: 'high',
    });
  });

  it('update overwrites a key that is patched again', () => {
    useDraftSessionStore.getState().init('proj-1', 'claude');

    useDraftSessionStore.getState().update({ planMode: true });
    useDraftSessionStore.getState().update({ planMode: false });

    expect(useDraftSessionStore.getState().config).toEqual({ adapterId: 'claude', planMode: false });
  });

  it('clear resets projectId and config back to empty', () => {
    useDraftSessionStore.getState().init('proj-1', 'claude');
    useDraftSessionStore.getState().update({ model: 'gpt-5.5' });

    useDraftSessionStore.getState().clear();

    expect(useDraftSessionStore.getState()).toMatchObject({ projectId: null, config: {} });
  });
});

describe('the settings of a draft that is opened again', () => {
  const garden = composerDraftKey('studio', DRAFT_CHAT_ID, 'garden');
  const chosen = { adapterId: 'codex', model: 'big', planMode: true };
  const session = { serverId: 'studio', projectId: 'garden', adapterId: 'codex', chatId: 'seedlings' };
  const store = () => useDraftSessionStore.getState();
  const open = (projectId: string) => {
    store().init(projectId, 'claude');
    return store().config;
  };
  const write = (text: string) => updateDraft(garden, () => ({ text, images: [] }));

  beforeEach(() => {
    open('garden');
    store().update(chosen);
    write('Half a thought');
  });

  it('come back with its text, and reach no other project or worker', () => {
    expect(open('orchard')).toEqual({ adapterId: 'claude' });
    useServersStore.setState({ activeId: 'attic' });
    expect(open('garden')).toEqual({ adapterId: 'claude' });
    useServersStore.setState({ activeId: 'studio' });
    expect(open('garden')).toEqual(chosen);
  });

  it('come back without text while a failed first send left its session', () => {
    write('');
    store().keepSession(garden, session);
    expect(open('garden')).toEqual(chosen);
  });

  it('start from the defaults once nothing is left to send, also for later text', () => {
    write('');
    expect(open('garden')).toEqual({ adapterId: 'claude' });
    write('Something new');
    expect(open('garden')).toEqual({ adapterId: 'claude' });
  });

  it('are gone once the message is sent', () => {
    store().forget(garden);
    expect(open('garden')).toEqual({ adapterId: 'claude' });
  });

  it('keep the provider of a session that waits for its first message, though nothing was chosen', () => {
    store().forget(garden);
    store().keepSession(garden, session);
    expect(open('garden')).toEqual({ adapterId: 'codex' });
    store().followDefault('claude');
    expect(store().config).toEqual({ adapterId: 'codex' });
    store().forget(garden);
    store().followDefault('claude');
    expect(store().config).toEqual({ adapterId: 'claude' });
  });

  it('go with their worker when it is removed', () => {
    store().keepSession(garden, session);
    useServersStore.setState({ servers: [server('attic')] });
    expect([store().chosen, store().sessions]).toEqual([{}, {}]);
  });

  it('survive an app restart, with the session of a first message that is not known to be in', async () => {
    store().keepSession(garden, session);
    await vi.waitFor(() => expect(disk.get('draft-session')).toContain('seedlings'));
    vi.resetModules();
    const { useDraftSessionStore: restarted } = await import('../draft-session');
    const drafts = await import('../composer-drafts');
    const servers = await import('../servers');
    await vi.waitFor(() => expect(drafts.useComposerDrafts.getState().drafts[garden]).toBeDefined());
    servers.useServersStore.setState({ activeId: 'studio' });
    restarted.getState().init('garden', 'claude');
    expect(restarted.getState().config).toEqual(chosen);
    expect(restarted.getState().sessions[garden]).toEqual(session);
  });
});
