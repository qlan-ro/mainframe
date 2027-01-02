/** Tauri commands for workers installed over SSH (src-tauri/src/personal_worker). */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { HostBridge } from '@qlan-ro/mainframe-types';
import { createWorkerSignIn } from './terminal';

export const personalWorkers: NonNullable<HostBridge['personalWorkers']> = {
  checkServer: (target, label, projectWorker) =>
    invoke('personal_worker_check_server', { target, label, projectWorker }),
  install: (workerId) => invoke('personal_worker_install', { workerId }),
  start: (workerId, cloudUrl) => invoke('personal_worker_start', { workerId, cloudUrl }),
  startWorkspace: (workerId, workspace) => invoke('personal_worker_start_workspace', { workerId, workspace }),
  stop: (workerId) => invoke('personal_worker_stop', { workerId }),
  list: () => invoke('personal_worker_list'),
  reconnect: (workerId, cloudUrl) => invoke('personal_worker_reconnect', { workerId, cloudUrl }),
  disconnect: (workerId) => invoke('personal_worker_disconnect', { workerId }),
  onDisconnected: (callback) =>
    listen<{ workerId: string }>('personal-worker:disconnected', ({ payload }) => callback(payload.workerId)),
  providers: (workerId) => invoke('personal_worker_providers', { workerId }),
  installProvider: (workerId, provider) => invoke('personal_worker_install_provider', { workerId, provider }),
  signIn: (workerId, provider, opts, handlers) => createWorkerSignIn(workerId, provider, opts, handlers),
};
