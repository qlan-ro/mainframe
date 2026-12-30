import { useCallback, useEffect, useRef, useState } from 'react';
import type { CloudApi, CloudInvitation, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { forgetProject, rememberMembers, type KnownMember } from '../cloud/known';
import { pendingCopies } from './invitation-links';
import { formatCloudError } from './cloud-errors';
import type { TeamAction } from './TeamActionDialog';

interface Roster {
  status: 'loading' | 'ready' | 'error';
  members: KnownMember[];
  links: CloudInvitation[];
  copies: Map<string, string>;
  error: string;
}

export function useRoster(api: CloudApi | null, project: CloudProject, revision: number) {
  const [roster, setRoster] = useState<Roster>({
    status: 'loading',
    members: [],
    links: [],
    copies: new Map(),
    error: '',
  });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!api) return;
    let active = true;
    const requested = Date.now();
    const pending = project.role === 'owner' ? api.pending(project.id) : Promise.resolve([]);
    void Promise.all([api.members(project.id), pending]).then(
      async ([members, pending]) => {
        if (!active) return;
        const links = pending
          .filter((l) => Date.parse(l.expiresAt) > Date.now())
          .sort((a, b) => Date.parse(b.expiresAt) - Date.parse(a.expiresAt));
        const copies =
          project.role === 'owner' ? await pendingCopies(project, links, requested) : new Map<string, string>();
        if (!active) return;
        setRoster({ status: 'ready', members, links, copies, error: '' });
        rememberMembers(project.membershipId, members);
      },
      (err) => {
        if (!active) return;
        const error = formatCloudError(err, 'Couldn’t load project members.');
        setRoster({ status: 'error', members: [], links: [], copies: new Map(), error });
      },
    );
    return () => {
      active = false;
    };
  }, [api, project, attempt, revision]);

  useEffect(() => {
    if (!api || !roster.links.length) return;
    const delay = Math.min(...roster.links.map((l) => Date.parse(l.expiresAt))) - Date.now();
    const timer = setTimeout(reload, Math.max(delay, 0));
    return () => clearTimeout(timer);
  }, [api, roster.links, reload]);
  return { roster, reload };
}

function run(api: CloudApi, project: CloudProject, action: TeamAction): Promise<unknown> {
  switch (action.kind) {
    case 'remove':
      return api.remove(project.id, action.member.membershipId);
    case 'transfer':
      return api.transfer(project.id, action.member.membershipId);
    case 'withdraw':
      return api.revoke(project.id, action.link.id);
    case 'leave':
      return api.remove(project.id, project.membershipId);
    case 'delete':
      return api.deleteProject(project.id);
  }
}

/** One confirmed change at a time: `ask` opens the dialog, `confirm` runs what it describes. */
export function useTeamAction(api: CloudApi | null, project: CloudProject, changed: () => void) {
  const [action, setAction] = useState<TeamAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();

  function ask(next: TeamAction | null) {
    setError('');
    if (!next && action?.kind === 'leave' && action.transferred) changed();
    setAction(next);
  }

  async function confirm() {
    if (!api || !action || busy) return;
    setBusy(true);
    setError('');
    try {
      if (action.kind === 'leave' && action.successor && !action.transferred) {
        await api.transfer(project.id, action.successor.membershipId);
        setAction({ ...action, transferred: true });
        void pendingCopies(project, [], Infinity);
      }
      await run(api, project, action);
      if (action.kind !== 'withdraw' && action.kind !== 'leave') await pendingCopies(project, [], Infinity);
      if (action.kind === 'leave') forgetProject(project.membershipId, 'left');
      if (action.kind === 'delete') forgetProject(project.membershipId, 'deleted');
      changed();
      if (mounted.current) setAction(null);
    } catch (err) {
      if (mounted.current) setError(formatCloudError(err, 'Couldn’t complete that change.'));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return { action: api ? action : null, busy, error, ask, confirm };
}

export function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
