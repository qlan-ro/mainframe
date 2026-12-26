import { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import {
  createCloudKnowledgeApi,
  type CloudInstructionRevision,
  type CloudKnowledge,
} from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { guardedLocalStorage } from '@/lib/guarded-storage';
import type { ProjectAccess } from './project-knowledge';

type Props = ProjectAccess & { value: CloudKnowledge };

function Revisions({ account, project, value }: Props) {
  const [rows, setRows] = useState<CloudInstructionRevision[]>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    let live = true;
    void createCloudKnowledgeApi(account.transport, project.id)
      .revisions()
      .then((data) => {
        if (live) setRows(data.filter((row) => row.revision <= value.revision).slice(0, 2));
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [project.id, account, value.revision]);
  if (failed) return <p role="alert">Couldn’t load the revisions. Reopen to retry.</p>;
  if (!rows) return <span role="status">Loading changes…</span>;
  return (
    <div className="max-h-[55vh] space-y-4 overflow-auto">
      {rows.map((row, i) => (
        <div key={row.revision} className="grid gap-1">
          <h3 className="text-sm font-medium">
            {i ? 'Previous' : 'Current'} · Revision {row.revision}
          </h3>
          <p className="whitespace-pre-wrap break-words text-sm">{row.instructions || 'No instructions'}</p>
        </div>
      ))}
    </div>
  );
}

function useAuthor({ account, project, value }: Props, read: number) {
  const [name, setName] = useState('');
  useEffect(() => {
    if (!value.authorId || read >= value.revision) return;
    let live = true;
    void account.api
      .members(project.id)
      .then((members) => {
        if (live) setName(members.find((m) => m.membershipId === value.authorId)?.name ?? '');
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [project.id, account, value.revision, value.authorId, read]);
  return name;
}

/** The last revision this person has read or written, kept on this device. */
function useRead({ project, value }: Props) {
  const key = 'mf:instructions-read:' + JSON.stringify([project.id, project.membershipId]);
  const [read, setRead] = useState(() => Number(guardedLocalStorage.getItem(key)));
  if (value.authorId === project.membershipId && read < value.revision) setRead(value.revision);
  useEffect(() => guardedLocalStorage.setItem(key, String(read)), [key, read]);
  return { read, markRead: () => setRead(value.revision) };
}

type DialogProps = { access: Props; first: boolean; open: boolean; onOpenChange: (open: boolean) => void };

function InstructionsDialog({ access, first, open, onOpenChange }: DialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Project instructions</DialogTitle>
          <DialogDescription>
            {first ? 'Every bot in this project follows these.' : 'Changes apply from each bot’s next turn.'}
          </DialogDescription>
        </DialogHeader>
        {first ? (
          <p className="max-h-[55vh] overflow-auto text-sm break-words whitespace-pre-wrap">
            {access.value.instructions}
          </p>
        ) : (
          <Revisions {...access} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Tells a member about project instructions they haven't read: the first ones they meet, then each edit. */
export function InstructionNotice({ access }: { access: Props }) {
  const { value } = access;
  const [open, setOpen] = useState(false);
  const { read, markRead } = useRead(access);
  const name = useAuthor(access, read);
  const first = read === 0;
  if (!open && (read >= value.revision || (first && !value.instructions))) return null;
  function show(next: boolean) {
    if (!next) markRead();
    setOpen(next);
  }
  return (
    <div className="flex items-start gap-2 py-4 text-body text-muted-foreground" data-testid="instruction-notice">
      <p className="min-w-0 flex-1">
        {first
          ? 'This project has instructions for its bots.'
          : `${name || 'The owner'} updated the project instructions.`}{' '}
        <Button
          variant="link"
          className="h-auto p-0 text-body"
          data-testid="instruction-changes"
          onClick={() => show(true)}
        >
          {first ? 'Read them' : 'View changes'}
        </Button>
      </p>
      <Button
        variant="ghost"
        size="icon-xs"
        className="-mt-0.5 -mr-2"
        aria-label="Dismiss"
        data-testid="instruction-dismiss"
        onClick={markRead}
      >
        <X />
      </Button>
      <InstructionsDialog access={access} first={first} open={open} onOpenChange={show} />
    </div>
  );
}
