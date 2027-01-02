import { requireOwner, watchOwner } from '@/features/chat/outbox/scope';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { pickedFolder } from '@qlan-ro/mainframe-client-core/sessions/draft-config';
import { getAdapters, getEffectiveModel } from '@/lib/api/adapters';
import { supportsCliModel } from '@/lib/cli-model';
import type { AdapterInfo, ProviderConfig } from '@qlan-ro/mainframe-types';
import { getProviderSettings } from '@/lib/api/settings';
import { getDraftConfig, rememberPicks, setDraftConfig, type DraftCfg } from '../runtime/draft-config';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { resolveDefaultAdapterId } from './default-adapter';
import { resolveDraftDefaults, supportedDraft } from './resolve-draft-defaults';
import { forgetUnplacedChoice, unplacedChoice } from './unplaced-draft';

export interface InitializeDraftArgs {
  current?: () => boolean;
  localId: string;
  /** null means "No project" (todo #346). */
  projectId: string | null;
  port: number;
  defaultAdapterId: string | null;
  adapters: AdapterInfo[];
  adapterId?: string;
  /**
   * Carried straight into the snapshot this call writes, iff this call's own
   * attempt wins the race (todo #346). Passing it in — rather than
   * patching it on afterward — means a SUPERSEDED call never patches at all:
   * it returns before `setDraftConfig` runs, so it can't leak its captured
   * `temporary` onto whichever later draft actually won the slot.
   */
  temporary?: boolean;
}

export async function initializeDraft(args: InitializeDraftArgs): Promise<DraftCfg> {
  const current = args.current ?? watchOwner();
  const retry = () => initializeDraft(args);
  const store = useNewThreadReady.getState();
  const attempt = store.beginInitialization(args.localId, retry, args.projectId);

  try {
    const [providers, adapters] = await Promise.all([
      getProviderSettings(args.port),
      args.adapters.length ? args.adapters : getAdapters(args.port),
    ]);
    requireOwner(current);
    const choice = () => (args.adapterId ? undefined : unplacedChoice(args.localId));
    const fallback = args.adapterId ?? resolveDefaultAdapterId(args.defaultAdapterId, adapters);
    let adapterId = choice()?.adapterId ?? fallback;
    for (;;) {
      const adapter = adapters.find((candidate) => candidate.id === adapterId);
      if (!adapter) throw new Error(`Cannot initialize draft: adapter ${adapterId} is unavailable`);
      const provider = providers[adapterId];
      const cliModel = await readCliModel(args, adapter, provider);
      requireOwner(current);
      const active = useNewThreadReady.getState().getInitialization(args.localId).attempt === attempt;
      const picked = active ? choice() : undefined;
      const latest = picked?.adapterId ?? fallback;
      if (active && latest !== adapterId) {
        adapterId = latest;
        continue;
      }
      const snapshot = supportedDraft(adapter, {
        ...resolveDraftDefaults(args.projectId, adapter, provider, cliModel, picked?.model),
        ...(cliModel && { cliModel }),
        ...picked,
        ...(args.temporary !== undefined && { temporary: args.temporary }),
      });
      if (!active) return getDraftConfig(args.localId) ?? snapshot;
      setDraftConfig(args.localId, snapshot);
      forgetUnplacedChoice(args.localId);
      useNewThreadReady.getState().completeInitialization(args.localId, attempt);
      useNewThreadReady.getState().markReady(args.localId);
      return getDraftConfig(args.localId) ?? snapshot;
    }
  } catch (error) {
    useNewThreadReady.getState().failInitialization(args.localId, attempt, error);
    throw error;
  }
}

export type DraftChoice = Pick<DraftCfg, 'model' | 'effort'>;

export async function reinitializeDraftAdapter(
  args: InitializeDraftArgs & { adapterId: string; choice?: DraftChoice },
): Promise<DraftCfg> {
  const existing = getDraftConfig(args.localId);
  if (!existing || !useNewThreadReady.getState().isReady(args.localId)) {
    throw new Error(`Cannot reinitialize draft: ${args.localId} has no ready snapshot`);
  }
  const owner = watchOwner();
  const attempt = useNewThreadReady.getState().beginReadyReplacement(args.localId);
  const folder = pickedFolder(existing);

  try {
    const providers = await getProviderSettings(args.port);
    requireOwner(owner);
    const adapter = args.adapters.find((candidate) => candidate.id === args.adapterId);
    if (!adapter) throw new Error(`Cannot initialize draft: adapter ${args.adapterId} is unavailable`);
    const provider = providers[args.adapterId];
    const saved = existing.picks?.providers?.[adapter.id];
    const cliModel = await readCliModel(args, adapter, provider, folder);
    const resolved = {
      ...resolveDraftDefaults(args.projectId, adapter, provider, cliModel, args.choice?.model ?? saved?.model),
      ...(cliModel && { cliModel }),
    };
    const initialization = useNewThreadReady.getState().getInitialization(args.localId);
    requireOwner(owner);
    const current = getDraftConfig(args.localId);
    if (initialization.attempt !== attempt || !current) return current ?? resolved;
    const mode = current.picks?.permissionMode;
    const snapshot = supportedDraft(adapter, {
      ...resolved,
      ...saved,
      ...(mode && { permissionMode: mode }),
      ...rememberPicks(current.picks, adapter.id, args.choice ?? {}),
      ...draftContext(current),
      ...args.choice,
    });
    if (pickedFolder(snapshot) !== folder) delete snapshot.cliModel;
    setDraftConfig(args.localId, snapshot);
    useNewThreadReady.getState().completeInitialization(args.localId, attempt);
    return snapshot;
  } catch (error) {
    useNewThreadReady.getState().completeInitialization(args.localId, attempt);
    throw error;
  }
}

function draftContext(current: DraftCfg) {
  return {
    ...(current.worktreePath !== undefined ? { worktreePath: current.worktreePath } : {}),
    ...(current.branchName !== undefined ? { branchName: current.branchName } : {}),
    ...(current.boundProjectPath !== undefined ? { boundProjectPath: current.boundProjectPath } : {}),
    ...(current.inputFolders !== undefined ? { inputFolders: current.inputFolders } : {}),
    ...(current.pendingWorktree !== undefined ? { pendingWorktree: current.pendingWorktree } : {}),
    ...(current.taskKey !== undefined ? { taskKey: current.taskKey } : {}),
    ...(current.task !== undefined ? { task: current.task } : {}),
    // An earlier attempt may have made a session with the other adapter.
    ...(current.requestId !== undefined ? { requestId: crypto.randomUUID() } : {}),
    ...(current.temporary !== undefined ? { temporary: current.temporary } : {}),
  };
}

/** Makes any adapter replacement still loading for `localId` lose, leaving its snapshot as it is. */
export function cancelDraftReplacement(localId: string): void {
  const store = useNewThreadReady.getState();
  if (!store.isReady(localId)) return;
  store.completeInitialization(localId, store.beginReadyReplacement(localId));
}

async function readCliModel(
  args: InitializeDraftArgs,
  adapter: AdapterInfo,
  provider?: ProviderConfig,
  folder?: string,
): Promise<string | null> {
  const inherited = !provider?.defaultModel || provider.defaultModel === 'default';
  if (!supportsCliModel(adapter.id) || !inherited) return null;
  const place = folderScope(null, folder);
  return getEffectiveModel(args.port, adapter.id, args.projectId ?? undefined, place).catch((error: unknown) => {
    console.warn('[new-thread/initializeDraft] model resolution failed', error);
    return null;
  });
}
