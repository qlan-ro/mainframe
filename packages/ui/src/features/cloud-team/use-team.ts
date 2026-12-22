import { useCallback, useEffect, useRef, useState } from 'react';
import type { CloudApi, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { forgetProject, rememberMembers, type KnownMember } from '../cloud/known';
import { formatCloudError } from './cloud-errors';
import type { InvitationLink, InvitationLinks } from './invitation-links';
import type { TeamAction } from './TeamActionDialog';

export type TeamCloud = { api: CloudApi; links: InvitationLinks };

interface Roster {
  status: 'loading' | 'ready' | 'error';
  members: KnownMember[];
  links: InvitationLink[];
  error: string;
}

export function useRoster(cloud: TeamCloud | null, project: CloudProject, revision: number) {
  const [roster, setRoster] = useState<Roster>({ status: 'loading', members: [], links: [], error: '' });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!cloud) return;
    let active = true;
    const pending = project.role === 'owner' ? cloud.links.list(project.id) : Promise.resolve([]);
    void Promise.all([cloud.api.members(project.id), pending]).then(
      ([members, links]) => {
        if (!active) return;
        setRoster({ status: 'ready', members, links, error: '' });
        rememberMembers(project.membershipId, members);
      },
      (err) => {
        if (!active) return;
        const error = formatCloudError(err, 'Couldn’t load project members.');
        setRoster({ status: 'error', members: [], links: [], error });
      },
    );
    return () => {
      active = false;
    };
  }, [cloud, project, attempt, revision]);

  return { roster, reload };
}

function run({ api, links }: TeamCloud, project: CloudProject, action: TeamAction): Promise<unknown> {
  switch (action.kind) {
    case 'remove':
      return api.remove(project.id, action.member.membershipId);
    case 'transfer':
      return api.transfer(project.id, action.member.membershipId);
    case 'withdraw':
      return links.withdraw(project.id, action.link.id);
    case 'leave':
      return api.remove(project.id, project.membershipId);
    case 'delete':
      return api.deleteProject(project.id);
  }
}

/** One confirmed change at a time: `ask` opens the dialog, `confirm` runs what it describes. */
export function useTeamAction(cloud: TeamCloud | null, project: CloudProject, changed: () => void) {
  const [action, setAction] = useState<TeamAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();

  function ask(next: TeamAction | null) {
    setError('');
    setAction(next);
  }

  async function confirm() {
    if (!cloud || !action || busy) return;
    setBusy(true);
    setError('');
    try {
      await run(cloud, project, action);
      if (action.kind === 'leave' || action.kind === 'delete') forgetProject(project.membershipId);
      changed();
      if (mounted.current) setAction(null);
    } catch (err) {
      if (mounted.current) setError(formatCloudError(err, 'Couldn’t complete that change.'));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return { action: cloud ? action : null, busy, error, ask, confirm };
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
