import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useAdapters } from '@/store/adapters';
import { AudienceSection } from '../shared-sessions/ShareAudience';
import { nameList, readersOf, workerMembers, type Audience } from './audience';
import type { SharedBotDraft, useSharedBotEdit } from './use-shared-bot-edit';

const DEFAULT = '__default__';

interface FieldsProps {
  edit: ReturnType<typeof useSharedBotEdit>;
  draft: SharedBotDraft;
  audience: Audience;
}
type Change = { draft: SharedBotDraft; disabled: boolean; change: (part: Partial<SharedBotDraft>) => void };

function ModelField({ adapterId, draft, disabled, change }: Change & { adapterId: string | null }) {
  const models = useAdapters().find((a) => a.id === adapterId)?.models ?? [];
  const known = !draft.model || models.some((m) => m.id === draft.model);
  const listed = known ? models : [{ id: draft.model!, label: draft.model! }, ...models];
  return (
    <Label className="flex items-center justify-between gap-3">
      Model
      <Select
        value={draft.model ?? DEFAULT}
        disabled={disabled}
        onValueChange={(model) => change({ model: model === DEFAULT ? null : model })}
      >
        <SelectTrigger className="w-56" aria-label="Model" data-testid="shared-bot-edit-model">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={DEFAULT} data-testid="shared-bot-edit-model-default">
            Worker’s default
          </SelectItem>
          {listed.map(({ id, label }) => (
            <SelectItem key={id} value={id} data-testid={`shared-bot-edit-model-${id}`}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Label>
  );
}

/** Says before saving who gets to read what was already written. */
function NewReaders({ edit, draft, audience }: FieldsProps) {
  const { base } = edit;
  if (!base) return null;
  const before = readersOf(audience, base) ?? [];
  const added = (readersOf(audience, { ...draft, workerId: base.workerId }) ?? []).filter((id) => !before.includes(id));
  const opened = draft.audience === 'project' && base.audience === 'selected';
  if (!added.length && !opened) return null;
  const who = added.length ? nameList(audience, added) : `Anyone who gets access to ${base.workerName}`;
  return (
    <Alert data-testid="shared-bot-edit-new-readers">
      <AlertDescription className="text-foreground">
        {who} will be able to read every conversation with {base.name}, including the earlier ones.
      </AlertDescription>
    </Alert>
  );
}

function AudienceField({ edit, draft, audience, disabled, change }: FieldsProps & Change) {
  const worker = edit.base!.workerName;
  const owner = audience.members.find((m) => m.role === 'owner')?.membershipId;
  const eligible = workerMembers(audience, edit.base!.workerId) ?? draft.membershipIds;
  const members = audience.members.filter((m) => m.membershipId !== owner && eligible.includes(m.membershipId));
  const toggle = (id: string) => {
    const chosen = draft.membershipIds;
    change({ membershipIds: chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id] });
  };
  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">Who can use it</p>
      <AudienceSection
        label="Who can use it"
        testId="shared-bot-audience"
        project={{ title: `Everyone with access to ${worker}`, detail: 'Including people who get access later.' }}
        selected={{ title: 'Selected members', detail: 'Only the people you choose, and you.' }}
        empty={`Nobody else has access to ${worker} yet.`}
        mode={draft.audience}
        onModeChange={(mode) => mode && change({ audience: mode })}
        members={members}
        selectedIds={draft.membershipIds}
        disabled={disabled}
        onToggle={toggle}
      />
      <NewReaders edit={edit} draft={draft} audience={audience} />
    </div>
  );
}

export function SharedBotFields({ edit, draft, audience }: FieldsProps) {
  const change = (part: Partial<SharedBotDraft>) => edit.setDraft({ ...draft, ...part });
  const field = { draft, change, disabled: edit.busy || !!edit.latest };
  return (
    <>
      <Label className="grid gap-2">
        Name
        <Input
          value={draft.name}
          disabled={field.disabled}
          data-testid="shared-bot-edit-name"
          onChange={(event) => change({ name: event.target.value })}
        />
      </Label>
      <div className="grid gap-2">
        <Label htmlFor="shared-bot-purpose">What it is for</Label>
        <Input
          id="shared-bot-purpose"
          data-testid="shared-bot-purpose"
          disabled={field.disabled}
          maxLength={200}
          value={draft.purpose ?? ''}
          onChange={(event) => change({ purpose: event.target.value })}
        />
        <p className="text-meta text-muted-foreground">Everyone who can use this bot sees this line.</p>
        <Label htmlFor="shared-bot-edit-instructions">Instructions</Label>
        <Textarea
          id="shared-bot-edit-instructions"
          data-testid="shared-bot-edit-instructions"
          className="max-h-48 min-h-20"
          autoFocus
          disabled={field.disabled}
          value={draft.instructions}
          onChange={(event) => change({ instructions: event.target.value })}
        />
        <p className="text-meta text-muted-foreground">Changes apply from the next message, in every conversation.</p>
      </div>
      <ModelField {...field} adapterId={edit.base!.adapterId} />
      <AudienceField {...field} edit={edit} audience={audience} />
    </>
  );
}
