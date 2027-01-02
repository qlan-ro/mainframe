import { requireOwner, watchOwner } from '@/features/chat/outbox/scope';
import { SESSION_CONFIG_IDS, type AdapterModel, type Chat } from '@qlan-ro/mainframe-types';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { pickedFolder } from '@qlan-ro/mainframe-client-core/sessions/draft-config';
import { draftConfigValues } from '@qlan-ro/mainframe-client-core/sessions/session-config';
import { createAcpSession } from '../../../lib/daemon/acp-sessions';
import { applySetupConfig } from '../../../lib/daemon/acp-session-config';
import { getEffectiveModel } from '../../../lib/api/adapters';
import { enableWorktree } from '../../../lib/api/git';
import { selectedModel, supportsCliModel, withCliModel } from '../../../lib/cli-model';
import { useAdaptersStore } from '../../../store/adapters';
import { contentsHere } from '../new-thread/draft-place';
import type { DraftCfg } from './draft-config';

export type InitializedDraft = DraftCfg &
  Required<
    Pick<DraftCfg, 'model' | 'permissionMode' | 'planMode' | 'effort' | 'fast' | 'ultracode' | 'adaptiveThinking'>
  >;

export function requireInitializedDraft(localId: string, cfg: DraftCfg): InitializedDraft {
  const fields = ['model', 'permissionMode', 'planMode', 'effort', 'fast', 'ultracode', 'adaptiveThinking'] as const;
  const missing = fields.filter((field) => cfg[field] === undefined);
  if (missing.length > 0) {
    throw new Error(`new-thread-coordinator: incomplete draft config for ${localId}: ${missing.join(', ')}`);
  }
  return cfg as InitializedDraft;
}

/** The model the picker shows; a draft moved to the CLI's own model does not hold which one that is. */
async function shownModel(port: number, cfg: InitializedDraft): Promise<AdapterModel | null> {
  const adapter = useAdaptersStore.getState().byId[cfg.adapterId];
  if (!adapter) return null;
  let cliModel: string | null | undefined = cfg.cliModel;
  if (!cliModel && cfg.model === 'default' && supportsCliModel(adapter.id)) {
    const place = folderScope(null, pickedFolder(cfg));
    cliModel = await getEffectiveModel(port, adapter.id, cfg.projectId ?? undefined, place).catch((error: unknown) => {
      console.warn('[new-thread/applyDraftTuning] model resolution failed', error);
      return null;
    });
  }
  return selectedModel(withCliModel(adapter, cliModel), cfg.model);
}

/** The draft's settings on the new chat, through `session/set_config_option` on its adapter's connection. */
export async function applyDraftTuning(port: number, chatId: string, cfg: InitializedDraft): Promise<void> {
  const current = watchOwner();
  const model = cfg.effort ? await shownModel(port, cfg) : null;
  requireOwner(current);
  const values = draftConfigValues(cfg, model);
  const reset = cfg.effort === null && cfg.picks?.providers?.[cfg.adapterId]?.effort === null && !cfg.ultracode;
  await applySetupConfig(
    port,
    cfg.adapterId,
    chatId,
    reset ? [...values, [SESSION_CONFIG_IDS.effort, 'default']] : values,
  );
}

export async function applyPendingWorktree(port: number, chatId: string, cfg: DraftCfg): Promise<void> {
  if (!cfg.pendingWorktree || cfg.projectId == null || cfg.temporary === true) return;
  const { baseBranch, branchName } = cfg.pendingWorktree;
  const shown = contentsHere(cfg);
  const contents = shown && {
    copyFiles: shown.copy ? shown.files : [],
    commands: shown.run ? shown.commands : [],
  };
  try {
    await enableWorktree(port, chatId, baseBranch, branchName, contents);
  } catch (err) {
    const reason = err instanceof Error && err.message ? err.message : String(err);
    throw new Error(`Couldn't create worktree "${branchName}": ${reason}`);
  }
}

export function createDraftChat(port: number, cfg: InitializedDraft): Promise<Chat> {
  const useWorktree = cfg.projectId != null && cfg.temporary !== true;
  const { worktreePath: path, branchName, boundProjectPath, inputFolders } = cfg;
  return createAcpSession(port, cfg.adapterId, {
    ...(cfg.projectId != null && { projectId: cfg.projectId }),
    ...(cfg.projectId != null && boundProjectPath !== undefined && { boundProjectPath }),
    ...(cfg.projectId != null && inputFolders?.length && { inputFolders }),
    ...(useWorktree && path !== undefined && branchName !== undefined && { worktree: { path, branchName } }),
    ...(cfg.taskKey && { taskKey: cfg.taskKey }),
    ...(cfg.requestId && { requestId: cfg.requestId }),
    model: cfg.model,
    permissionMode: cfg.permissionMode,
    ...(cfg.temporary === true && { temporary: true }),
  });
}
