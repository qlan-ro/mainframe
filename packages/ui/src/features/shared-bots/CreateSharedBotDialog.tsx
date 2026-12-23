import type { ReactNode } from 'react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { DELEGATION_LABELS, formatProviderSummary } from '../bot-templates/helpers';
import { listNames } from '../shared-sessions/types';
import { nameList, readersOf, useAudience, type Scope } from './audience';
import { useCreateBot } from './use-create-bot';

/** Where the owner goes for what a shared bot needs first. */
export interface Prepare {
  /** Shares a private bot as a template. Undefined while there is no private bot to share. */
  template?: () => void;
  privateBot: () => void;
  worker: () => void;
}
type Props = { scope: Scope; prepare: Prepare; onClose: () => void; onCreated: (bot: SharedBot) => void };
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
    <Label className="grid content-start gap-1.5">
      <span>{label}</span>
      <Select value={value} onValueChange={onChange} disabled={items.length === 0}>
        <SelectTrigger aria-label={label} data-testid={`shared-bot-create-${slug}`}>
          <SelectValue placeholder={items.length ? `Choose a ${label.toLowerCase()}` : 'Loading…'} />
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
type MissingProps = { title: string; action: string; testId: string; onAction: () => void; children: ReactNode };

function Readers({ form, audience }: { form: Form; audience: ReturnType<typeof useAudience> }) {
  const now =
    form.worker && nameList(audience, readersOf(audience, { workerId: form.worker.id, audience: 'project' }) ?? []);
  return (
    <>
      {form.worker && (
        <p className="text-sm text-muted-foreground" data-testid="shared-bot-create-audience">
          Everyone with access to {form.worker.name} can read every conversation with this bot, including people who get
          access later.{now && ` Right now that’s ${now}.`}
        </p>
      )}
      {form.error && (
        <Alert variant="fail" data-testid="shared-bot-create-error">
          <AlertDescription>{form.error}</AlertDescription>
        </Alert>
      )}
    </>
  );
}

function Missing({ title, action, testId, onAction, children }: MissingProps) {
  return (
    <div className="grid content-start justify-items-start gap-1.5 text-sm" data-testid={testId}>
      <p className="leading-none font-medium">{title}</p>
      <p className="text-muted-foreground">{children}</p>
      <Button size="sm" variant="outline" data-testid={`${testId}-action`} onClick={onAction}>
        {action}
      </Button>
    </div>
  );
}

function NoTemplate({ prepare }: { prepare: Prepare }) {
  const { template, privateBot } = prepare;
  return (
    <Missing
      title="Template"
      testId="shared-bot-create-no-template"
      action={template ? 'Share a bot as a template…' : 'Create a private bot'}
      onAction={template ?? privateBot}
    >
      A shared bot starts from a template, and this project has none yet.{' '}
      {template
        ? 'Share one of your own bots as a template first.'
        : 'Create a private bot, then share it as a template from its menu in Bots.'}
    </Missing>
  );
}

/** Says why a worker the owner expects isn't offered. */
function overSsh(workers: Item[]) {
  if (!workers.length) return;
  const it = workers.length > 1 ? 'them' : 'it';
  return `${listNames(workers.map((w) => w.name))} can’t run shared bots yet, because Mainframe set ${it} up over SSH.`;
}

function WorkerChoice({ form, prepare }: { form: Form; prepare: Prepare }) {
  const { status, workers, ownerOnly } = form.options;
  const reason = overSsh(ownerOnly);
  if (status === 'ready' && !workers.length)
    return (
      <Missing
        title="Project worker"
        testId="shared-bot-create-no-worker"
        action="Open Workers"
        onAction={prepare.worker}
      >
        {reason
          ? `A shared bot runs on a project worker. ${reason} Add a server that’s already set up.`
          : 'A shared bot runs on a project worker, and this project has none that can run bots yet.'}
      </Missing>
    );
  return (
    <div className="grid content-start gap-1.5">
      <Picker
        label="Project worker"
        value={form.choice.workerId}
        items={workers}
        onChange={(workerId) => form.choose({ workerId })}
      />
      {reason && (
        <p className="text-meta text-muted-foreground" data-testid="shared-bot-create-over-ssh">
          {reason}
        </p>
      )}
    </div>
  );
}

function Starts({ form, prepare }: { form: Form; prepare: Prepare }) {
  const { options, choice } = form;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {options.status === 'ready' && !options.templates.length ? (
        <NoTemplate prepare={prepare} />
      ) : (
        <Picker
          label="Template"
          value={choice.templateId}
          items={options.templates}
          onChange={(templateId) => form.choose({ templateId })}
        />
      )}
      <WorkerChoice form={form} prepare={prepare} />
    </div>
  );
}

function Fields({ form, prepare }: { form: Form; prepare: Prepare }) {
  const { options, choice, template } = form;
  return (
    <>
      {options.status === 'loading' && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading templates and workers…
        </p>
      )}
      {options.status === 'error' && (
        <Alert variant="fail">
          <AlertDescription>Couldn’t load templates and workers. Close and try again.</AlertDescription>
        </Alert>
      )}
      {options.status !== 'error' && <Starts form={form} prepare={prepare} />}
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

export function CreateSharedBotDialog({ scope, prepare, onClose, onCreated }: Props) {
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
        <Fields form={form} prepare={prepare} />
        <Readers form={form} audience={audience} />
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
