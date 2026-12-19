import type { Chat } from '@qlan-ro/mainframe-types';
import { draftConfigValues } from '@qlan-ro/mainframe-client-core/sessions/session-config';
import { createAcpSession } from '../../../lib/daemon/acp-sessions';
import { applySetupConfig } from '../../../lib/daemon/acp-session-config';
import { enableWorktree } from '../../../lib/api/git';
import { mfToast } from '../../../lib/toast';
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

/** The draft's settings on the new chat, through `session/set_config_option` on its adapter's connection. */
export function applyDraftTuning(port: number, chatId: string, cfg: InitializedDraft): Promise<void> {
  return applySetupConfig(port, cfg.adapterId, chatId, draftConfigValues(cfg));
}

export async function applyPendingWorktree(port: number, chatId: string, cfg: DraftCfg): Promise<void> {
  if (!cfg.pendingWorktree || cfg.projectId == null || cfg.temporary === true) return;
  const { baseBranch, branchName } = cfg.pendingWorktree;
  try {
    await enableWorktree(port, chatId, baseBranch, branchName);
  } catch (err) {
    console.warn('[new-thread-coordinator] applyPendingWorktree failed', { chatId, err });
    mfToast.error(`Couldn't create worktree "${branchName}"`, {
      description: 'The session continues in the main repository.',
      chatId,
    });
  }
}

export function createDraftChat(port: number, cfg: InitializedDraft): Promise<Chat> {
  const useWorktree = cfg.projectId != null && cfg.temporary !== true;
  const { worktreePath: path, branchName, boundProjectPath, inputFolders } = cfg;
  return createAcpSession(port, cfg.adapterId, {
    ...(cfg.projectId != null && { projectId: cfg.projectId }),
    ...(cfg.projectId != null && boundProjectPath !== undefined && { boundProjectPath }),
    ...(cfg.projectId != null && boundProjectPath !== undefined && inputFolders?.length && { inputFolders }),
    ...(useWorktree && path !== undefined && branchName !== undefined && { worktree: { path, branchName } }),
    model: cfg.model,
    permissionMode: cfg.permissionMode,
    ...(cfg.temporary === true && { temporary: true }),
  });
}
