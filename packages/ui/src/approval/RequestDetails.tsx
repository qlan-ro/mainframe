import type { ReactNode } from 'react';
import type { ApprovalView } from '@/lib/tauri/approval-window';
import { Facts } from './Facts';
import { Name } from '@/features/credentials/Name';
import { RequestIds } from './RequestIds';
import { Warnings } from './Warnings';

/** Characters the address box shows without scrolling. */
const FITS = 180;

/** What the approval makes possible, first in one sentence and then field by field. */
export function RequestDetails({ view, children }: { view: ApprovalView; children?: ReactNode }) {
  return (
    <div className="grid gap-4">
      <header className="grid gap-1.5">
        <h1 className="text-title font-semibold text-foreground" data-testid="approval-title">
          <Title view={view} />
        </h1>
        <p className="text-sm text-ink-secondary">
          <Consequence view={view} />
        </p>
        {view.request.grant?.send && (
          <>
            <code
              className="max-h-24 overflow-y-auto rounded-md bg-muted p-2 text-meta break-all"
              tabIndex={0}
              data-testid="approval-address"
            >
              <Address send={view.request.grant.send} />
            </code>
            {view.request.grant.send.length > FITS && (
              <p className="text-meta text-ink-secondary">Long address. Scroll to read all of it.</p>
            )}
            <p className="text-meta text-ink-secondary">Query values, headers and the request body aren’t shown.</p>
          </>
        )}
      </header>
      <Warnings view={view} />
      <Facts view={view} />
      {children}
      <RequestIds view={view} />
    </div>
  );
}

/** The method and the address, exactly as signed. */
function Address({ send }: { send: string }) {
  const end = Math.max(send.indexOf(' '), 0);
  return (
    <>
      <strong>{send.slice(0, end)}</strong>
      {send.slice(end)}
    </>
  );
}

function Title({ view }: { view: ApprovalView }) {
  const { action, credential, grant } = view.request;
  const name = <Name text={credential?.name ?? ''} quoted />;
  switch (action) {
    case 'create':
      return credential?.purpose === 'voice' ? <>Add your OpenAI key for voice?</> : <>Add the credential {name}?</>;
    case 'rename':
      return (
        <>
          Rename <Name text={credential?.previousName ?? ''} quoted /> to {name}?
        </>
      );
    case 'replace_value':
      return <>Replace the value of {name}?</>;
    case 'change_rules':
      return <>Change where {name} can be used?</>;
    case 'grant':
      return (
        <>
          Let {grant?.grantee.kind === 'bot' ? <Name text={grant.granteeName} /> : 'this session'} use {name}?
        </>
      );
    case 'replace_key':
      return <>Let another key approve changes?</>;
  }
}

function Consequence({ view }: { view: ApprovalView }) {
  const { action, credential, grant } = view.request;
  switch (action) {
    case 'create':
      return credential?.purpose === 'voice'
        ? 'Voice conversations will use it, and OpenAI bills your account. Mainframe never uses it for an agent.'
        : 'Nobody can use it yet. An agent has to ask first, and you decide.';
    case 'rename':
      return 'Only the name changes. Whoever can use it now still can.';
    case 'replace_value':
      return 'Whoever can use it now keeps access and gets the new value.';
    case 'change_rules':
      return 'Changing sites or access removes existing permissions. Agents will have to ask again.';
    case 'grant':
      return grant?.send
        ? 'It asked so it can send this. Mainframe adds the value itself.'
        : 'It can send requests with it. Mainframe adds the value itself.';
    case 'replace_key':
      return 'This Mac will no longer be able to approve anything on this worker. The other key will.';
  }
}
