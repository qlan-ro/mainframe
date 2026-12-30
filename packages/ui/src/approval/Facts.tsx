import type { ReactNode } from 'react';
import type { CredentialAccess } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { approvalWindow, type ApprovalView } from '@/lib/tauri/approval-window';
import { Name } from '@/features/credentials/Name';
import { ACCESS, durationText, shortKey, workerText } from './request-text';

function Fact({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 py-2 text-sm" data-testid={testId}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="grid min-w-0 gap-0.5 text-foreground">{children}</dd>
    </div>
  );
}

function Rules({ access, hosts, before }: { access: CredentialAccess; hosts: string[]; before?: string[] }) {
  return (
    <>
      <span>{ACCESS[access].name}</span>
      <span className="text-meta text-muted-foreground">{ACCESS[access].text}</span>
      <Hosts hosts={hosts} before={before} />
    </>
  );
}

function Hosts({ hosts, before }: { hosts: string[]; before?: string[] }) {
  return (
    <ul className="grid gap-0.5">
      {hosts.map((host) => (
        <li key={host} className="font-mono text-meta leading-5 break-all">
          {host}
          {before && !before.includes(host) && <span className="ml-2 font-sans text-warning">new</span>}
        </li>
      ))}
    </ul>
  );
}

/** Every signed field a person can judge. The bare ids are under "Show details". */
export function Facts({ view }: { view: ApprovalView }) {
  const { credential, grant, storage } = view.request;
  return (
    <dl className="divide-y divide-border border-y border-border">
      {grant && <GrantFacts view={view} grant={grant} />}
      {view.before && (
        <Fact label="Now" testId="approval-before">
          <Rules access={view.before.access} hosts={view.before.hosts} />
        </Fact>
      )}
      {credential && (
        <Fact label={view.before ? 'After' : 'Allows'} testId="approval-rules">
          <Rules access={grant?.access ?? credential.access} hosts={credential.hosts} before={view.before?.hosts} />
          {grant && grant.access !== credential.access && (
            <span className="text-meta text-muted-foreground">
              The credential itself is {ACCESS[credential.access].name.toLowerCase()}.
            </span>
          )}
        </Fact>
      )}
      {grant && (
        <Fact label="How long" testId="approval-duration">
          {grant.send ? (
            <>
              <span>Once: one request, then it has to ask again.</span>
              <span>In every session: all projects and bots, on these sites, until you remove it in Settings.</span>
            </>
          ) : (
            durationText(grant.duration, grant.grantee.kind === 'bot' ? grant.granteeName : undefined)
          )}
        </Fact>
      )}
      {view.newKeyId && (
        <Fact label="New key" testId="approval-new-key">
          <span className="font-mono text-meta leading-5">{shortKey(view.newKeyId)}</span>
        </Fact>
      )}
      {view.worker.host && (
        <Fact label="Worker" testId="approval-worker">
          <Name text={view.worker.name} />
          {view.worker.host && <span className="text-meta break-all text-muted-foreground">{view.worker.host}</span>}
        </Fact>
      )}
      {storage && (
        <Fact label="Saved in" testId="approval-storage">
          {storage === 'keychain' ? 'The keychain' : 'A file without encryption'} on {workerText(view.worker)}
        </Fact>
      )}
    </dl>
  );
}

type Grant = NonNullable<ApprovalView['request']['grant']>;

function GrantFacts({ view, grant }: { view: ApprovalView; grant: Grant }) {
  const bot = grant.grantee.kind === 'bot';
  return (
    <>
      <Fact label={grant.chatId ? 'Session' : 'Who'} testId="approval-grantee">
        {grant.chatId && (
          <span className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <Name text={view.chatTitle || 'Untitled session'} quoted />
            </span>
            <Button
              data-testid="approval-open-session"
              variant="link"
              className="h-auto p-0"
              onClick={() => void approvalWindow.openSession()}
            >
              Open session
            </Button>
          </span>
        )}
        <span>
          {bot && (
            <>
              Bot <Name text={grant.granteeName} /> ·{' '}
            </>
          )}
          Project <Name text={grant.projectName} />
        </span>
        {grant.chatId && <span className="text-meta text-muted-foreground">Agents can change the session name.</span>}
        {bot && (
          <span className="text-meta text-muted-foreground">
            Other agents on this worker can ask it to send requests for them.
          </span>
        )}
      </Fact>
    </>
  );
}
