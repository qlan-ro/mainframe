import { describe, it, expect, beforeEach } from 'vitest';
import { DRAFT_CHAT_ID, useDraftSessionStore } from '../draft-session';

const reset = () => useDraftSessionStore.setState({ projectId: null, config: {} });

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
