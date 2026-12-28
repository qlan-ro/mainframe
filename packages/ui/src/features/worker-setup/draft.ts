import type { WorkerProvider } from '@qlan-ro/mainframe-types';
import { nameFromAddress } from '../daemon/apply-pairing';
import type { Owned } from './owned-projects';
import { removeSetup, saveSetup, type WorkerSetup } from './setups';
import { runSetup } from './run-setup';
import { showSetup, closeWorkerSetup, useSetupView } from './view';

/** The wizard's answers before anything runs. */
export type SetupDraft = {
  access?: 'personal' | 'project';
  /** The owner's membership in the chosen project, so a replaced membership never matches. */
  membershipId: string;
  via: 'ssh' | 'prepared';
  target: string;
  name: string;
  publicId: string;
  projectWide: boolean;
  providers: Record<WorkerProvider, boolean>;
};
export type EditDraft = (change: Partial<SetupDraft>) => void;

export function newDraft(change: Partial<SetupDraft>): SetupDraft {
  return {
    membershipId: '',
    via: 'ssh',
    target: '',
    name: '',
    publicId: '',
    projectWide: true,
    providers: { claude: true, codex: true },
    ...change,
  };
}

export function draftFrom({ project, target, name, publicId, projectWide, providers }: WorkerSetup): SetupDraft {
  return {
    access: project ? 'project' : 'personal',
    membershipId: project?.membershipId ?? '',
    via: target ? 'ssh' : 'prepared',
    target: target ?? '',
    name,
    publicId: target ? '' : (publicId ?? ''),
    projectWide: target ? true : projectWide,
    providers: { claude: providers.includes('claude'), codex: providers.includes('codex') },
  };
}

export const ownedChoice = ({ membershipId }: SetupDraft, owned?: Owned) =>
  owned?.projects.find((p) => p.membershipId === membershipId);

const validName = (name: string) => !!name && !/[/\\]/.test(name);

/** A web address of a computer that runs Mainframe already, instead of an SSH login. */
export const isAddress = ({ target }: SetupDraft) => /^https?:\/\//i.test(target.trim());

/** What the worker is called when nobody names it. */
export function defaultName(draft: SetupDraft): string {
  const target = draft.target.trim();
  if (!isAddress(draft)) return target.slice(target.lastIndexOf('@') + 1);
  try {
    return nameFromAddress(target);
  } catch {
    return '';
  }
}

export const hasProvider = ({ providers }: SetupDraft) => Object.values(providers).some(Boolean);

export function serverReady(draft: SetupDraft) {
  const { access, via, target, name, publicId } = draft;
  if (access === 'personal') return !!target.trim();
  if (!access || !validName(name.trim())) return false;
  return via === 'ssh' ? !!target.trim() && !isAddress(draft) : /^[a-zA-Z0-9_-]{1,128}$/.test(publicId.trim());
}

const randomPublicId = () => crypto.randomUUID().replace(/-/g, '');

function setupFrom(draft: SetupDraft, owned?: Owned): WorkerSetup {
  const chosen = draft.access === 'project' ? ownedChoice(draft, owned) : undefined;
  const ssh = draft.access === 'personal' || draft.via === 'ssh';
  const publicId = ssh ? randomPublicId() : draft.publicId.trim();
  return {
    id: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    name: draft.name.trim(),
    target: ssh ? draft.target.trim() : undefined,
    // Each member of a project worker needs a workspace of their own, and this installs only the owner's.
    projectWide: !ssh && draft.projectWide,
    providers: ssh ? (['claude', 'codex'] as const).filter((p) => draft.providers[p]) : [],
    done: [],
    ...(chosen && owned
      ? {
          publicId,
          project: {
            id: chosen.id,
            membershipId: chosen.membershipId,
            name: chosen.name,
            accountId: owned.account.profile.id,
          },
        }
      : {}),
  };
}

const answers = ({ name, target, publicId, projectWide, project }: WorkerSetup) =>
  JSON.stringify([name, target, target ? '' : publicId, projectWide, project?.membershipId]);

/** Starts the setup. An unchanged retry of `previous` keeps its registration, which may already have arrived. */
export function startSetup(draft: SetupDraft, owned: Owned | undefined, previous?: WorkerSetup) {
  const fresh = setupFrom(draft, owned);
  const same = previous && answers(previous) === answers(fresh);
  const setup = same ? { ...previous, providers: fresh.providers } : fresh;
  if (previous) removeSetup(previous.id);
  saveSetup(setup);
  const { view } = useSetupView.getState();
  if (!setup.project && view?.background) closeWorkerSetup();
  else showSetup(setup.id);
  void runSetup(setup.id);
}
