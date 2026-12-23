import { useEffect, useState } from 'react';
import type { CloudInvitation } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { Account } from '../lib/cloud/account';
import { invitationProblem, setInvitationLink, type InvitationProblem } from '../lib/cloud/invitation';
import { refreshSharedDirectory } from '../lib/shared-bots/directory';

type Answer = 'accept' | 'decline';
type State = {
  invitation?: CloudInvitation;
  busy?: Answer;
  problem?: InvitationProblem;
  done?: 'joined' | 'declined';
};

/** Reads one invitation and answers it. A lost answer is safe to send again. */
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

  async function answer(choice: Answer) {
    const { invitation } = state;
    if (!invitation || state.busy) return;
    setState({ invitation, busy: choice });
    try {
      await api[choice](link);
      setState({ invitation, done: choice === 'accept' ? 'joined' : 'declined' });
      if (choice === 'accept') void refreshSharedDirectory();
    } catch (error) {
      const problem = invitationProblem(error);
      setState({ invitation: problem.retry ? invitation : undefined, problem });
    }
  }

  return {
    ...state,
    answer,
    reload: () => {
      setState({});
      setAttempt((n) => n + 1);
    },
    dismiss: () => setInvitationLink(null),
  };
}
