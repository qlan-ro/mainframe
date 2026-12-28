import { useRef, useState } from 'react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import {
  extractTemplateFromBot,
  type CloudBotTemplate,
  type CloudBotTemplatePayload,
  type CloudTemplatesApi,
} from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAdapters } from '@/store/adapters';
import { FadeLabel } from '@/components/ui/fade-label';
import { describeModel } from '../projects/settings/bot-rows';
import { DELEGATION_LABELS } from './helpers';
import { formatCloudError, isRevisionConflict } from '../cloud-team/cloud-errors';

const NEW_TEMPLATE = '__new__';

interface PublishTemplateDialogProps {
  open: boolean;
  api: CloudTemplatesApi;
  bots: readonly ProjectBot[];
  templates: readonly CloudBotTemplate[];
  initialTarget: CloudBotTemplate | null;
  onClose: () => void;
  onSaved: (template: CloudBotTemplate) => void;
  onConflictReload: () => void;
}

export function PublishTemplateDialog(props: PublishTemplateDialogProps) {
  if (!props.open) return null;
  const key = `${props.initialTarget?.id ?? NEW_TEMPLATE}:${props.initialTarget?.revision ?? 0}`;
  return <PublishTemplateForm key={key} {...props} />;
}

function PublishTemplateForm({
  api,
  bots,
  templates,
  initialTarget,
  onClose,
  onSaved,
  onConflictReload,
}: PublishTemplateDialogProps) {
  const [botId, setBotId] = useState(() => bots[0]?.id ?? '');
  const [targetId, setTargetId] = useState(() => initialTarget?.id ?? NEW_TEMPLATE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestIdRef = useRef<{ key: string; id: string } | null>(null);

  const selectedBot = bots.find((b) => b.id === botId) ?? null;
  const targetTemplate = targetId === NEW_TEMPLATE ? null : (templates.find((t) => t.id === targetId) ?? null);
  const preview = selectedBot ? extractTemplateFromBot(selectedBot) : null;
  const isReplace = targetTemplate !== null;
  const canSubmit = preview !== null && preview.name.length > 0 && !busy;

  function requestIdFor(key: string): string {
    if (requestIdRef.current?.key !== key) {
      requestIdRef.current = { key, id: crypto.randomUUID() };
    }
    return requestIdRef.current.id;
  }

  async function submit() {
    if (!preview || !selectedBot || !canSubmit) return;
    setBusy(true);
    setError('');
    try {
      const saved = targetTemplate
        ? await api.replace(targetTemplate.id, { ...preview, confirmed: true, revision: targetTemplate.revision })
        : await api.publish({ ...preview, confirmed: true, requestId: requestIdFor(`${selectedBot.id}:${targetId}`) });
      onSaved(saved);
      onClose();
    } catch (err) {
      if (isRevisionConflict(err)) {
        setError(
          'This template changed before your update. The latest version has been reloaded—review and try again.',
        );
        onConflictReload();
      } else {
        setError(formatCloudError(err, 'Couldn’t share bot template.'));
      }
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent showCloseButton={false} data-testid="bot-template-publish-dialog">
        <DialogHeader>
          <DialogTitle>{isReplace ? `Replace ${targetTemplate.name} template` : 'Share bot template'}</DialogTitle>
          <DialogDescription>
            Review the exact settings to share with project members. Existing member bots are not updated automatically.
          </DialogDescription>
        </DialogHeader>
        {bots.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="bot-template-no-bots">
            Create a private bot first, then share it as a template.
          </p>
        ) : (
          <div className="grid gap-4">
            <BotSelectors
              bots={bots}
              templates={templates}
              botId={botId}
              targetId={targetId}
              busy={busy}
              onBotChange={setBotId}
              onTargetChange={setTargetId}
            />
            {preview && <ReviewPreview payload={preview} />}
          </div>
        )}
        {error && (
          <p className="text-sm text-destructive" role="alert" data-testid="bot-template-publish-error">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={busy}
            data-testid="bot-template-publish-cancel"
          >
            Cancel
          </Button>
          {bots.length > 0 && (
            <Button
              type="button"
              busy={busy}
              disabledReason={canSubmit || busy ? undefined : 'Choose a bot and a destination first'}
              onClick={() => void submit()}
              data-testid="bot-template-publish-confirm"
            >
              {error ? 'Try again' : isReplace ? 'Replace template' : 'Share template'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BotSelectors({
  bots,
  templates,
  botId,
  targetId,
  busy,
  onBotChange,
  onTargetChange,
}: {
  bots: readonly ProjectBot[];
  templates: readonly CloudBotTemplate[];
  botId: string;
  targetId: string;
  busy: boolean;
  onBotChange: (id: string) => void;
  onTargetChange: (id: string) => void;
}) {
  return (
    <div className="grid gap-3">
      <Label className="grid gap-1.5">
        Source bot
        <Select value={botId} onValueChange={onBotChange} disabled={busy}>
          <SelectTrigger aria-label="Source bot" data-testid="bot-template-source-bot">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {bots.map((bot) => (
              <SelectItem key={bot.id} value={bot.id} data-testid={`bot-template-source-bot-${bot.id}`}>
                {bot.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Label>
      {templates.length > 0 && (
        <Label className="grid gap-1.5">
          Destination
          <Select value={targetId} onValueChange={onTargetChange} disabled={busy}>
            <SelectTrigger aria-label="Destination" data-testid="bot-template-target">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NEW_TEMPLATE} data-testid="bot-template-target-new">
                New template
              </SelectItem>
              {templates.map((t) => (
                <SelectItem key={t.id} value={t.id} data-testid={`bot-template-target-${t.id}`}>
                  Replace {t.name} (v{t.revision})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Label>
      )}
    </div>
  );
}

function ReviewPreview({ payload }: { payload: CloudBotTemplatePayload }) {
  const adapters = useAdapters();
  return (
    <div className="grid gap-3">
      <div
        className="grid gap-2 rounded-md border border-border bg-muted/30 p-3 text-xs"
        data-testid="bot-template-review-shared"
      >
        <p className="font-medium">Shared with project members</p>
        <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-2 gap-y-1">
          <dt className="text-muted-foreground">Name</dt>
          <dd className="flex min-w-0 font-medium">
            <FadeLabel>{payload.name}</FadeLabel>
          </dd>
          <dt className="text-muted-foreground">Delegation</dt>
          <dd>{DELEGATION_LABELS[payload.delegation]}</dd>
          <dt className="text-muted-foreground">Provider</dt>
          <dd className="flex min-w-0">
            <FadeLabel>{describeModel(adapters, payload.adapterId, payload.model)}</FadeLabel>
          </dd>
          <dt className="text-muted-foreground">Skills</dt>
          <dd className="flex flex-wrap gap-1">
            {payload.skills.length > 0 ? (
              payload.skills.map((s) => (
                <Badge key={s} variant="secondary" className="text-xs font-normal">
                  {s}
                </Badge>
              ))
            ) : (
              <span className="text-muted-foreground">None</span>
            )}
          </dd>
          <dt className="text-muted-foreground">Instructions</dt>
          <dd className="min-w-0 whitespace-pre-wrap text-muted-foreground">{payload.instructions || 'None'}</dd>
        </dl>
      </div>
      <Alert data-testid="bot-template-review-excluded">
        <AlertDescription className="text-xs">
          Never shared: conversations, bot memory, personal instructions, credentials, local paths, and private files.
        </AlertDescription>
      </Alert>
    </div>
  );
}
