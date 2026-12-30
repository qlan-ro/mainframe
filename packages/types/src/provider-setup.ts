import type { WorkerProviderStatus } from './host/host-bridge.js';

/**
 * Installing and signing in to Claude Code and Codex on the computer the daemon runs on
 * (`/api/provider-setup`). The daemon pushes a provider's whole status as `provider.setup.updated`
 * on every change; clients replace their copy.
 */

export type ProviderSetupStep = 'install' | 'sign-in';

/** The step under way, or the last one. */
export interface ProviderSetupRun {
  step: ProviderSetupStep;
  state: 'running' | 'succeeded' | 'failed' | 'cancelled';
  /** The end of what the installer printed. Always empty for a sign-in, whose output stays in the daemon. */
  output: string;
  /**
   * The page to finish a sign-in on, for when the browser did not open. Only while it runs, and only in the list read by
   * the client on this computer that started it: never in `provider.setup.updated` or another client's answer.
   */
  signInUrl?: string;
  startedAt: number;
  finishedAt?: number;
  /** Why a failed step failed, in one plain sentence. */
  error?: string;
}

export interface LocalProviderStatus extends WorkerProviderStatus {
  /** Why Mainframe can't install or sign in here, in one plain sentence. Offer `docsUrl` instead. */
  blocked?: string;
  /** What Install and Sign in run, for display only. */
  installCommand: string;
  signInCommand: string;
  /** The provider's own instructions. */
  docsUrl: string;
  run?: ProviderSetupRun;
}
