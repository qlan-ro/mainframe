import { useState, useEffect } from 'react';
import {
  createCloudKnowledgeApi,
  type CloudInstructionRevision,
  type CloudKnowledge,
} from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { rememberKnowledge, type ProjectAccess } from './project-knowledge';

type Props = ProjectAccess & { value: CloudKnowledge };

type EditorProps = { access: Props; close: () => void };
function useEditor({ access, close }: EditorProps) {
  const [base, setBase] = useState<CloudKnowledge>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { account, project, value } = access;
  const owner = project.role === 'owner';
  const stale = !!base && base.revision !== value.revision;
  async function save() {
    if (!base || !owner || stale || busy) return;
    setBusy(true);
    try {
      const data = await createCloudKnowledgeApi(account.transport, project.id).save({
        revision: base.revision,
        instructions: text,
      });
      rememberKnowledge({ account, project }, data);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save changes.');
      setBusy(false);
    }
  }
  function reload() {
    setBase(undefined);
    setError('');
  }
  function change(input: string) {
    setBase(base ?? value);
    setText(input);
  }
  return { owner, base, busy, stale, error, reload, change, text, save, value };
}

export function TeamInstructions(props: EditorProps) {
  const { owner, base, busy, stale, error, reload, change, text, save, value } = useEditor(props);
  return (
    <div className="grid gap-3 pt-2">
      <Label className="grid gap-2">
        Project instructions
        <Textarea
          className="min-h-28"
          data-testid="project-instructions-input"
          readOnly={!owner}
          maxLength={8000}
          disabled={busy}
          value={owner && base ? text : value.instructions}
          onChange={(event) => change(event.target.value)}
        />
      </Label>
      <p className="text-sm text-muted-foreground">
        {owner
          ? 'Everyone in this project can read these instructions. Changes apply on the next turn.'
          : 'Only the project owner can edit these instructions.'}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {stale && <Conflict latest={value.instructions} reload={reload} />}
      {owner && (
        <Button
          data-testid="save-team-instructions"
          className="justify-self-end"
          disabled={busy || stale || !base || text.trim() === value.instructions}
          onClick={() => void save()}
        >
          Save for everyone
        </Button>
      )}
    </div>
  );
}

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

export function InstructionNotice({ access }: { access: Props }) {
  const { project, value } = access;
  const [open, setOpen] = useState(false);
  const key = 'mf:instructions-read:' + JSON.stringify([project.id, project.membershipId]);
  const [read, setRead] = useState(() => Number(localStorage.getItem(key)));
  const name = useAuthor(access, read);
  if (!open && read >= value.revision) return null;
  function change(next: boolean) {
    if (!next) {
      localStorage.setItem(key, String(value.revision));
      setRead(value.revision);
    }
    setOpen(next);
  }
  return (
    <div className="text-sm text-muted-foreground">
      {name || 'The owner'} updated the coordinator instructions.{' '}
      <Button
        variant="link"
        size="sm"
        className="h-auto p-0"
        data-testid="instruction-changes"
        onClick={() => change(true)}
      >
        View changes
      </Button>
      <Dialog open={open} onOpenChange={change}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Project instructions</DialogTitle>
            <DialogDescription>Changes apply to your next message.</DialogDescription>
          </DialogHeader>
          <Revisions {...access} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Conflict({ latest, reload }: { latest: string; reload: () => void }) {
  return (
    <div role="alert" className="space-y-2 text-sm">
      <p>The instructions changed while you were editing. Copy your edits before reloading.</p>
      <p className="whitespace-pre-wrap break-words">{latest}</p>
      <Button data-testid="reload-team-instructions" variant="outline" onClick={reload}>
        Reload latest
      </Button>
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
