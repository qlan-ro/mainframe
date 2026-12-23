import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { MoveTarget } from '@qlan-ro/mainframe-types';
import { useSharedWork } from '../cloud/workspace';
import type { MoveDestination } from './destinations';
import { useOffersStore } from './offers';
import { useMoveDestinations } from './use-destinations';

export type Target = { kind: 'worker'; worker: MoveDestination } | { kind: 'member'; member: CloudMember };
export interface Targets {
  workers: MoveDestination[];
  people: CloudMember[];
  /** False while the project's members are still on their way. */
  settled: boolean;
}

/** Where a chat of this project can go: the owner's other workers, then the project's other members. */
export function useHandOffTargets(localId: string): Targets {
  const workers = useMoveDestinations(localId);
  const work = useSharedWork(localId);
  const project = work?.project;
  const entry = useOffersStore((s) => (project && s.account === work?.account ? s.projects[project.id] : undefined));
  const people = (entry?.members ?? []).filter((member) => member.membershipId !== project?.membershipId);
  return { workers, people, settled: !project || !!entry };
}

export const targetId = (target: Target) =>
  target.kind === 'worker' ? `worker:${target.worker.id}` : `member:${target.member.membershipId}`;
export const targetLabel = (target: Target) => (target.kind === 'worker' ? target.worker.label : target.member.name);

export const allTargets = ({ workers, people }: Targets): Target[] => [
  ...workers.map((worker) => ({ kind: 'worker' as const, worker })),
  ...people.map((member) => ({ kind: 'member' as const, member })),
];

/** The agent only knows a name. One that fits nothing, or two things, selects nothing. */
export function suggestedTarget(targets: Targets, named: MoveTarget | null | undefined): Target | undefined {
  if (!named) return undefined;
  const wanted = named.name.trim().toLowerCase();
  const found = allTargets(targets).filter((t) => t.kind === named.kind && targetLabel(t).toLowerCase() === wanted);
  return found.length === 1 ? found[0] : undefined;
}
