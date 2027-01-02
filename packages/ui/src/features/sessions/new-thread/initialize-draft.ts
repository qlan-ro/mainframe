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
import { resolveDraftDefaults } from './resolve-draft-defaults';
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
    const picked = args.adapterId ? undefined : unplacedChoice(args.localId);
    const adapterId = args.adapterId ?? picked?.adapterId ?? resolveDefaultAdapterId(args.defaultAdapterId, adapters);
    const adapter = adapters.find((candidate) => candidate.id === adapterId);
    if (!adapter) throw new Error(`Cannot initialize draft: adapter ${adapterId} is unavailable`);
    const resolved = { ...(await resolveSnapshot(args, adapter, providers[adapterId], picked?.model)), ...picked };
    requireOwner(current);
    const snapshot: DraftCfg = args.temporary !== undefined ? { ...resolved, temporary: args.temporary } : resolved;
    const initialization = useNewThreadReady.getState().getInitialization(args.localId);
    if (initialization.attempt !== attempt) return getDraftConfig(args.localId) ?? snapshot;
    setDraftConfig(args.localId, snapshot);
    forgetUnplacedChoice(args.localId);
    useNewThreadReady.getState().completeInitialization(args.localId, attempt);
    useNewThreadReady.getState().markReady(args.localId);
    return getDraftConfig(args.localId) ?? snapshot;
  } catch (error) {
    useNewThreadReady.getState().failInitialization(args.localId, attempt, error);
    throw error;
  }
}

/** What the user picked for the new adapter; read when its load lands, and only the winning attempt writes it. */
export type DraftChoice = Partial<Pick<DraftCfg, 'model' | 'effort' | 'permissionMode'>>;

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
    const resolved = await resolveSnapshot(args, adapter, provider, args.choice?.model ?? saved?.model, folder);
    const initialization = useNewThreadReady.getState().getInitialization(args.localId);
    requireOwner(owner);
    const current = getDraftConfig(args.localId);
    if (initialization.attempt !== attempt || !current) return current ?? resolved;
    const mode = current.picks?.permissionMode;
    const snapshot: DraftCfg = {
      ...resolved,
      ...saved,
      ...(mode && { permissionMode: mode === 'auto' && !adapter.capabilities.autoMode ? 'default' : mode }),
      ...rememberPicks(current.picks, adapter.id, args.choice ?? {}),
      ...(current.worktreePath !== undefined ? { worktreePath: current.worktreePath } : {}),
      ...(current.branchName !== undefined ? { branchName: current.branchName } : {}),
      ...(current.boundProjectPath !== undefined ? { boundProjectPath: current.boundProjectPath } : {}),
      ...(current.inputFolders !== undefined ? { inputFolders: current.inputFolders } : {}),
      ...(current.pendingWorktree !== undefined ? { pendingWorktree: current.pendingWorktree } : {}),
      ...(current.taskKey !== undefined ? { taskKey: current.taskKey } : {}),
      ...(current.task !== undefined ? { task: current.task } : {}),
      // An earlier attempt may have made a session with the other adapter.
      ...(current.requestId !== undefined ? { requestId: crypto.randomUUID() } : {}),
      // Switching adapters must not silently drop the user's temporary choice (todo #346).
      ...(current.temporary !== undefined ? { temporary: current.temporary } : {}),
      ...args.choice,
    };
    if (pickedFolder(snapshot) !== folder) delete snapshot.cliModel;
    setDraftConfig(args.localId, snapshot);
    useNewThreadReady.getState().completeInitialization(args.localId, attempt);
    return snapshot;
  } catch (error) {
    useNewThreadReady.getState().completeInitialization(args.localId, attempt);
    throw error;
  }
}

/** Makes any adapter replacement still loading for `localId` lose, leaving its snapshot as it is. */
export function cancelDraftReplacement(localId: string): void {
  const store = useNewThreadReady.getState();
  if (!store.isReady(localId)) return;
  store.completeInitialization(localId, store.beginReadyReplacement(localId));
}

async function resolveSnapshot(
  args: InitializeDraftArgs,
  adapter: AdapterInfo,
  provider?: ProviderConfig,
  /** A model the user chose: features and effort follow its capabilities, not the default's. */
  model?: string,
  folder?: string,
): Promise<DraftCfg> {
  const inherited = !provider?.defaultModel || provider.defaultModel === 'default';
  const place = folderScope(null, folder);
  const cliModel =
    supportsCliModel(adapter.id) && inherited
      ? await getEffectiveModel(args.port, adapter.id, args.projectId ?? undefined, place).catch((error: unknown) => {
          console.warn('[new-thread/initializeDraft] model resolution failed', error);
          return null;
        })
      : null;
  return {
    ...resolveDraftDefaults(args.projectId, adapter, provider, cliModel, model),
    ...(cliModel ? { cliModel } : {}),
  };
}
