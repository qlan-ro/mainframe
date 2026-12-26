import type { CredentialRequest } from '@qlan-ro/mainframe-types';
import { Name } from './Name';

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
        <>
          <Name text={grant?.sessionName || 'Untitled session'} quoted /> wants to use {name} ·{' '}
          {grant?.access === 'read' ? 'Read only' : 'Read and write'}
        </>
      );
    case 'replace_key':
      return 'Let another key approve changes';
  }
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Where it comes from, as far as the worker knows, and how long there is to answer. */
export function RequestOrigin({ request }: { request: CredentialRequest }) {
  const { grant, valueFrom, expiresAt } = request;
  return (
    <>
      {grant && (
        <>
          In the project <Name text={grant.projectName} />.{' '}
        </>
      )}
      {valueFrom && (
        <>
          Sent from <Name text={valueFrom.deviceName} />.{' '}
        </>
      )}
      Expires at {clock(expiresAt)}.
    </>
  );
}
