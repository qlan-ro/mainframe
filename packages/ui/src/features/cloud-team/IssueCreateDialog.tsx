import { FieldMessage } from '@/components/ui/field-feedback';
import { useEffect, useRef, useState } from 'react';
import type { CloudApi, CloudIssue, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { CloudAway } from '../cloud/CloudAway';
import { useDiscardGuard } from '../shared/use-discard-guard';
import { formatCloudError, memberLabel, UNASSIGNED } from './cloud-errors';

interface IssueCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: CloudApi;
  project: CloudProject;
  members: readonly CloudMember[];
  onCreated: (issue: CloudIssue) => void;
}

export function IssueCreateDialog({ open, onOpenChange, api, project, members, onCreated }: IssueCreateDialogProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assigneeId, setAssigneeId] = useState<string>(UNASSIGNED);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestIdRef = useRef(crypto.randomUUID());
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function resetDraft() {
    setTitle('');
    setDescription('');
    setAssigneeId(UNASSIGNED);
    setError('');
    requestIdRef.current = crypto.randomUUID();
  }

  const { leave, keepOpen } = useDiscardGuard({
    changed: title.trim() !== '' || description.trim() !== '' || assigneeId !== UNASSIGNED,
    saving: busy,
    body: 'This task is not created yet.',
    onClose: () => {
      resetDraft();
      onOpenChange(false);
    },
  });

  async function submit() {
    const trimmed = title.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');
    try {
      const created = await api.createIssue(project.id, {
        title: trimmed,
        description: description.trim() || undefined,
        assigneeId: assigneeId === UNASSIGNED ? null : assigneeId,
        requestId: requestIdRef.current,
      });
      if (!mountedRef.current) return;
      resetDraft();
      onCreated(created);
      onOpenChange(false);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(formatCloudError(err, 'Couldn’t create the task. Try again.'));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : leave())}>
      <DialogContent showCloseButton={false} data-testid="cloud-issues-create-dialog" onInteractOutside={keepOpen}>
        <DialogHeader>
          <DialogTitle>New task</DialogTitle>
          <DialogDescription>Shared with all members of {project.name}.</DialogDescription>
        </DialogHeader>
        <CloudAway />
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Label className="grid gap-1.5">
            Title
            <Input
              lead
              value={title}
              disabled={busy}
              placeholder="What needs to happen?"
              data-testid="cloud-issues-create-title"
              onChange={(event) => {
                setTitle(event.target.value);
                requestIdRef.current = crypto.randomUUID();
              }}
            />
          </Label>
          <Label className="grid gap-1.5">
            Description
            <Textarea
              value={description}
              disabled={busy}
              placeholder="Optional context for teammates"
              data-testid="cloud-issues-create-description"
              onChange={(event) => {
                setDescription(event.target.value);
                requestIdRef.current = crypto.randomUUID();
              }}
            />
          </Label>
          <div className="grid gap-1.5">
            <Label htmlFor="cloud-issues-create-assignee">Assignee</Label>
            <Select
              value={assigneeId}
              disabled={busy}
              onValueChange={(value) => {
                setAssigneeId(value);
                requestIdRef.current = crypto.randomUUID();
              }}
            >
              <SelectTrigger
                id="cloud-issues-create-assignee"
                className="w-full"
                aria-label="Assignee"
                data-testid="cloud-issues-create-assignee"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                {members.map((member) => (
                  <SelectItem key={member.membershipId} value={member.membershipId}>
                    {memberLabel(member, project.membershipId)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {error && (
            <div data-testid="cloud-issues-create-error">
              <FieldMessage error={error} />
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => leave()}
              data-testid="cloud-issues-create-cancel"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              busy={busy}
              disabledReason={title.trim() ? undefined : 'Give the task a title first'}
              data-testid="cloud-issues-create-submit"
            >
              {error ? 'Try again' : 'Create task'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
