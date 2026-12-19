import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { DELEGATION_LABELS, formatProviderSummary } from '../bot-templates/helpers';
import { audienceText, useAudience, type Scope } from './audience';
import { useCreateBot } from './use-create-bot';

type Props = { scope: Scope; onClose: () => void; onCreated: (bot: SharedBot) => void };
type Item = { id: string; name: string };

function Picker({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: Item[];
  onChange: (id: string) => void;
}) {
  const slug = label.toLowerCase().replace(/\W+/g, '-');
  return (
    <Label className="grid gap-1.5">
      <span>{label}</span>
      <Select value={value} onValueChange={onChange} disabled={items.length === 0}>
        <SelectTrigger aria-label={label} data-testid={`shared-bot-create-${slug}`}>
          <SelectValue placeholder={items.length ? `Choose a ${label.toLowerCase()}` : 'None available'} />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.id} value={item.id} data-testid={`shared-bot-create-${slug}-${item.id}`}>
              {item.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Label>
  );
}

function Review({ template }: { template: CloudBotTemplate }) {
  const skills = template.skills.length ? template.skills.join(', ') : 'None';
  return (
    <section aria-label="Template review" className="grid min-h-0 gap-2 rounded-md border border-border p-3 text-sm">
      <p className="text-meta text-muted-foreground" data-testid="shared-bot-create-revision">
        Revision {template.revision} · {formatProviderSummary(template.adapterId, template.model)} ·{' '}
        {DELEGATION_LABELS[template.delegation]} · Skills: {skills}
      </p>
      <pre className="max-h-56 min-h-0 overflow-auto whitespace-pre-wrap break-words font-mono text-mono text-foreground">
        {template.instructions || 'No instructions.'}
      </pre>
    </section>
  );
}

type Form = ReturnType<typeof useCreateBot>;

function Confirm({ form, audience }: { form: Form; audience: ReturnType<typeof useAudience> }) {
  return (
    <>
      {form.worker && (
        <p className="text-sm text-muted-foreground" data-testid="shared-bot-create-audience">
          {audienceText(audience, form.worker.id)} will read every conversation with this bot.
        </p>
      )}
      <Label className="flex items-start gap-2 text-sm font-normal">
        <Checkbox
          checked={form.confirmed}
          disabled={!form.template || !form.worker}
          data-testid="shared-bot-create-confirm"
          onCheckedChange={(value) => form.setConfirmed(value === true)}
        />
        <span>I reviewed this exact template revision and who can read the bot.</span>
      </Label>
      {form.error && (
        <Alert variant="fail" data-testid="shared-bot-create-error">
          <AlertDescription>{form.error}</AlertDescription>
        </Alert>
      )}
    </>
  );
}

function Fields({ form }: { form: Form }) {
  const { options, choice, template } = form;
  return (
    <>
      {options.status === 'loading' && <p role="status">Loading templates and workers…</p>}
      {options.status === 'error' && (
        <Alert variant="fail">
          <AlertDescription>Couldn’t load templates and workers. Close and try again.</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Picker
          label="Template"
          value={choice.templateId}
          items={options.templates}
          onChange={(templateId) => form.choose({ templateId })}
        />
        <Picker
          label="Project worker"
          value={choice.workerId}
          items={options.workers}
          onChange={(workerId) => form.choose({ workerId })}
        />
      </div>
      {template && <Review template={template} />}
      <Label className="grid gap-1.5">
        <span>Name</span>
        <Input
          value={choice.name}
          data-testid="shared-bot-create-name"
          className="focus-visible:focus-line-inset"
          onChange={(event) => form.choose({ name: event.target.value })}
        />
      </Label>
    </>
  );
}

export function CreateSharedBotDialog({ scope, onClose, onCreated }: Props) {
  const audience = useAudience(scope);
  const form = useCreateBot(scope, onCreated);
  return (
    <Dialog open onOpenChange={(open) => !open && !form.busy && onClose()}>
      <DialogContent className="max-h-[90vh] gap-4 overflow-auto sm:max-w-2xl" data-testid="shared-bot-create">
        <DialogHeader>
          <DialogTitle>Create shared bot</DialogTitle>
          <DialogDescription>
            A shared bot runs on a project worker. Everyone with access to that worker can read all its conversations.
          </DialogDescription>
        </DialogHeader>
        <Fields form={form} />
        <Confirm form={form} audience={audience} />
        <DialogFooter>
          <Button
            size="sm"
            variant="outline"
            disabled={form.busy}
            data-testid="shared-bot-create-cancel"
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!form.ready || form.busy}
            data-testid="shared-bot-create-submit"
            onClick={() => void form.create()}
          >
            {form.busy ? 'Creating…' : 'Create shared bot'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
