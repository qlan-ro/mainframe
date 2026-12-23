import { useState, useEffect } from 'react';
import {
  createCloudKnowledgeApi,
  type CloudInstructionRevision,
  type CloudKnowledge,
} from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { TURN_CONTEXT_LIMITS } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { InstructionsField } from '../projects/settings/InstructionsField';
import { useInstructionDraft } from '../projects/settings/use-instruction-draft';
import { rememberKnowledge, type ProjectAccess } from './project-knowledge';

type Props = ProjectAccess & { value: CloudKnowledge };

/** Project instructions everyone in a shared project reads. Only the owner edits them. */
export function TeamInstructions({ access, labelledBy }: { access: Props; labelledBy: string }) {
  const { account, project, value } = access;
  const owner = project.role === 'owner';
  const key = JSON.stringify(['team', account.profile.id, project.membershipId]);
  const draft = useInstructionDraft(key, value.instructions, async (text) => {
    const api = createCloudKnowledgeApi(account.transport, project.id);
    const remember = (data: CloudKnowledge) => rememberKnowledge({ account, project }, data);
    try {
      remember(await api.save({ revision: value.revision, instructions: text.trim() }));
    } catch (error) {
      await api.get().then(remember, () => undefined);
      throw error;
    }
  });
  return (
    <InstructionsField
      labelledBy={labelledBy}
      draft={draft}
      latest={value.instructions}
      readOnly={!owner}
      maxBytes={TURN_CONTEXT_LIMITS.projectInstructions}
      saveLabel="Save for everyone"
      saveTestId="save-team-instructions"
      note={
        owner
          ? 'Everyone in this project can read these. Changes apply from each bot’s next turn.'
          : 'Only the project owner can change these.'
      }
    />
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
  const seen = read >= value.revision || value.authorId === project.membershipId;
  const name = useAuthor(access, seen);
  if (!open && seen) return null;
  function change(next: boolean) {
    if (!next) {
      localStorage.setItem(key, String(value.revision));
      setRead(value.revision);
    }
    setOpen(next);
  }
  return (
    <div className="text-sm text-muted-foreground">
      {name || 'The owner'} updated the project instructions.{' '}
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

function useAuthor({ account, project, value }: Props, seen: boolean) {
  const [name, setName] = useState('');
  useEffect(() => {
    if (!value.authorId || seen) return;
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
  }, [project.id, account, value.revision, value.authorId, seen]);
  return name;
}
