import { useEffect, useState } from 'react';
import type { CloudInvitation } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { Account } from '../lib/cloud/account';
import { invitationProblem, setInvitationLink, type InvitationProblem } from '../lib/cloud/invitation';

type State = {
  invitation?: CloudInvitation;
  busy?: boolean;
  problem?: InvitationProblem;
  declined?: boolean;
};

/** Reads one invitation and declines it. A lost answer is safe to send again. */
export function useInvitation({ api }: Account, link: string) {
  const [state, setState] = useState<State>({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stopped = false;
    api.previewInvitation(link).then(
      (invitation) => !stopped && setState({ invitation }),
      (error: unknown) => !stopped && setState({ problem: invitationProblem(error) }),
    );
    return () => {
      stopped = true;
    };
  }, [api, link, attempt]);

  async function decline() {
    const { invitation } = state;
    if (!invitation || state.busy) return;
    setState({ invitation, busy: true });
    try {
      await api.decline(link);
      setState({ invitation, declined: true });
    } catch (error) {
      const problem = invitationProblem(error);
      setState({ invitation: problem.retry ? invitation : undefined, problem });
    }
  }

  return {
    ...state,
    decline,
    reload: () => {
      setState({});
      setAttempt((n) => n + 1);
    },
    dismiss: () => setInvitationLink(null),
  };
}
