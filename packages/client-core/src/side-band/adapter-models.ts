import type { AdapterInfo, DaemonEvent } from '@qlan-ro/mainframe-types';

export type AdapterModelsEvent = Extract<DaemonEvent, { type: 'adapter.models.updated' }>;

type ModelState = Partial<
  Pick<
    AdapterInfo,
    | 'installed'
    | 'capabilities'
    | 'forkUnavailableReason'
    | 'executableSource'
    | 'models'
    | 'modelsRevision'
    | 'catalogSource'
  >
>;

export function applyAdapterModelsEvent<T extends ModelState>(adapter: T, event: AdapterModelsEvent): T {
  const { installed, capabilities, forkUnavailableReason, executableSource, models, modelsRevision } = event;
  let updated = adapter;
  if (installed !== undefined && installed !== updated.installed) updated = { ...updated, installed };
  if (capabilities !== undefined) updated = { ...updated, capabilities };
  if (forkUnavailableReason !== undefined) updated = { ...updated, forkUnavailableReason };
  if (executableSource !== undefined) updated = { ...updated, executableSource };
  if (adapter.modelsRevision === undefined || modelsRevision > adapter.modelsRevision) {
    return { ...updated, models, modelsRevision, catalogSource: 'probed' };
  }
  return updated;
}
