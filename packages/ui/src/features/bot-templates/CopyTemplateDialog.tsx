import { useState } from 'react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import type { CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { Badge } from '@/components/ui/badge';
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
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { resolveDefaultAdapterId } from '../sessions/new-thread/default-adapter';
import { projectBots } from '@/lib/api/project-bots';
import { addSpecialist } from '../projects/bot-directory';
import { BotSkillsField } from '../projects/bot-skills/BotSkillsField';
import { skillsReady, useAvailableSkills } from '../projects/bot-skills/use-bot-skills';
import { DELEGATION_LABELS } from './helpers';
import { formatCloudError } from '../cloud-team/cloud-errors';

interface CopyTemplateDialogProps {
  template: CloudBotTemplate | null;
  localId: string;
  port: number;
  onClose: () => void;
  onCreated: (bot: ProjectBot | undefined) => void;
}

export function CopyTemplateDialog({ template, localId, port, onClose, onCreated }: CopyTemplateDialogProps) {
  if (!template) return null;
  return (
    <CopyTemplateForm
      key={`${template.id}:${template.revision}`}
      template={template}
      localId={localId}
      port={port}
      onClose={onClose}
      onCreated={onCreated}
    />
  );
}

function CopyTemplateForm({
  template,
  localId,
  port,
  onClose,
  onCreated,
}: {
  template: CloudBotTemplate;
  localId: string;
  port: number;
  onClose: () => void;
  onCreated: (bot: ProjectBot | undefined) => void;
}) {
  const adapters = useAdapters().filter((a) => a.installed);
  const preferred = useSettingsStore((s) => s.general.defaultAdapterId);
  const [name, setName] = useState(template.name);
  const [adapter, setAdapter] = useState(() => {
    const templateMatch = template.adapterId ? adapters.find((a) => a.id === template.adapterId)?.id : undefined;
    const preferredMatch = adapters.find((a) => a.id === preferred)?.id;
    return resolveDefaultAdapterId(templateMatch ?? preferredMatch, adapters);
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [skills, setSkills] = useState(() => [...template.skills]);
  const available = useAvailableSkills(
    `${port}|${localId}|${adapter}`,
    () => projectBots.skills(port, localId, adapter),
    skills.length > 0,
  );
  const valid = name.trim().length > 0 && adapters.some((a) => a.id === adapter) && skillsReady(skills, available);

  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    try {
      const model = template.model && template.adapterId === adapter ? template.model : undefined;
      const created = await addSpecialist(port, localId, {
        name: name.trim(),
        instructions: template.instructions,
        adapterId: adapter,
        ...(model ? { model } : {}),
        skills,
        delegation: template.delegation,
      });
      onCreated(created);
      onClose();
    } catch (err) {
      setError(formatCloudError(err, 'Couldn’t create bot from template.'));
      if (skills.length) available.reload();
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent showCloseButton={!busy} data-testid="bot-template-copy-dialog">
        <DialogHeader>
          <DialogTitle>Create private bot from template</DialogTitle>
          <DialogDescription>
            Creates a new private bot on your active worker in this project. Starts with no chat and grants no worker
            access.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Label className="grid gap-2">
            Bot name
            <Input
              autoFocus
              disabled={busy}
              data-testid="bot-template-copy-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Label>
          <Label className="grid gap-2">
            Provider on active worker
            <Select value={adapter} onValueChange={setAdapter} disabled={!adapters.length || busy}>
              <SelectTrigger aria-label="Provider" data-testid="bot-template-copy-provider">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {adapters.map((a) => (
                  <SelectItem key={a.id} value={a.id} data-testid={`bot-template-copy-provider-${a.id}`}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Label>
          {!adapters.length && (
            <p className="text-sm text-muted-foreground" role="status">
              Install a provider on your active worker to create a bot.
            </p>
          )}
          <TemplateSummary template={template} />
          <BotSkillsField selected={skills} onChange={setSkills} available={available} disabled={busy} />
          {error && (
            <p className="text-sm text-destructive" role="alert" data-testid="bot-template-copy-error">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={busy}
              data-testid="bot-template-copy-cancel"
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || busy} data-testid="bot-template-copy-confirm">
              {busy ? 'Creating…' : 'Create private bot'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TemplateSummary({ template }: { template: CloudBotTemplate }) {
  return (
    <div className="grid gap-2 rounded-md border border-border bg-muted/30 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">Copied settings (v{template.revision})</span>
        <Badge variant="outline">{DELEGATION_LABELS[template.delegation]}</Badge>
      </div>
      <p className="whitespace-pre-wrap text-muted-foreground">{template.instructions || 'No instructions.'}</p>
    </div>
  );
}
