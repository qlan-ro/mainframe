import type { CredentialRequest } from '@qlan-ro/mainframe-types';
import { FadeLabel } from '@/components/ui/fade-label';
import { Name } from './Name';
import { useApprovedOn } from './requests';

/** What a request wants, in one line. */
export function RequestTitle({ request }: { request: CredentialRequest }) {
  const { action, credential, grant } = request;
  const name = <Name text={credential?.name ?? ''} quoted />;
  switch (action) {
    case 'create':
      return credential?.purpose === 'voice' ? 'Add an OpenAI key for voice' : <>Add {name}</>;
    case 'rename':
      return (
        <>
          Rename <Name text={credential?.previousName ?? ''} quoted /> to {name}
        </>
      );
    case 'replace_value':
      return <>Replace the value of {name}</>;
    case 'change_rules':
      return <>Change where {name} can be used</>;
    case 'grant':
      if (grant?.duration === 'always')
        return (
          <>
            Let <Name text={grant.granteeName} /> use {name} in every chat
          </>
        );
      return (
        <span className="flex min-w-0 gap-1">
          <FadeLabel>
            <Name text={grant?.sessionName || 'Untitled session'} quoted />
          </FadeLabel>{' '}
          <FadeLabel className="max-w-3/4 shrink-0">wants to use {name}</FadeLabel>
        </span>
      );
    case 'replace_key':
      return 'Let another key approve changes';
  }
}

export const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** What it may do, where it comes from as far as the worker knows, and where and until when to answer. */
export function RequestOrigin({ request }: { request: CredentialRequest }) {
  const { grant, valueFrom, expiresAt } = request;
  const approveOn = useApprovedOn();
  return (
    <>
      {grant && (
        <>
          {grant.access === 'read' ? 'Read only' : 'Read and write'}. In <Name text={grant.projectName} />.{' '}
        </>
      )}
      {valueFrom && (
        <>
          Sent from <Name text={valueFrom.deviceName} />.{' '}
        </>
      )}
      {approveOn && `Approve this on ${approveOn}. `}
      Expires at {clock(expiresAt)}.
    </>
  );
}
