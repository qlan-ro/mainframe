import { useId, useState, type ReactNode } from 'react';
import type { Credential, CredentialAccess, CredentialChange } from '@qlan-ro/mainframe-types';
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
import { useAsk } from './use-ask';

export type FormKind = 'create' | 'rename' | 'rules';

const COPY: Record<FormKind, { title: string; text: string }> = {
  create: {
    title: 'Add a credential',
    text: 'Mainframe adds the value to an agent’s requests to these hosts.',
  },
  rename: { title: 'Rename credential', text: 'Whoever can use it now still can.' },
  rules: {
    title: 'Change hosts and access',
    text: 'Changing sites or access removes existing permissions. Agents will have to ask again.',
  },
};

/** Host names as typed, one per line. A pasted address is reduced to its host. */
export function parseHosts(text: string): string[] {
  const hosts = text.split(/[\s,]+/).map((entry) => {
    const pasted = /^https:\/\/([^/?#]+)/i.exec(entry);
    return pasted ? pasted[1]! : entry;
  });
  return Array.from(new Set(hosts.filter(Boolean)));
}

function changeFrom(
  kind: FormKind,
  credential: Credential | null,
  name: string,
  hosts: string,
  access: CredentialAccess,
) {
  const rules = { hosts: parseHosts(hosts), access };
  if (kind === 'create' || !credential)
    return { action: 'create', name: name.trim(), purpose: 'agent', ...rules } satisfies CredentialChange;
  if (kind === 'rename')
    return { action: 'rename', credentialId: credential.id, name: name.trim() } satisfies CredentialChange;
  return { action: 'change_rules', credentialId: credential.id, ...rules } satisfies CredentialChange;
}

interface Props {
  kind: FormKind;
  credential: Credential | null;
  worker: string;
  /** New values go into a file that other programs can read. */
  inFile: boolean;
  onClose: () => void;
}

/** Everything about a credential but its value: the approval window asks for that. */
export function CredentialForm({ kind, credential, worker, inFile, onClose }: Props) {
  const [name, setName] = useState(credential?.name ?? '');
  const [hosts, setHosts] = useState(credential?.hosts.join('\n') ?? '');
  const [access, setAccess] = useState<CredentialAccess>(credential?.access ?? 'read');
  const { ask, busy, problem } = useAsk(worker);
  const named = kind !== 'rules';
  const ruled = kind !== 'rename';
  const complete = (!named || name.trim() !== '') && (!ruled || parseHosts(hosts).length > 0);
  const about = (codes: string[]) => (problem?.code && codes.includes(problem.code) ? problem.text : undefined);
  const nameProblem = about(['invalid_name', 'name_taken']);
  const hostProblem = about(['invalid_hosts']);

  async function submit() {
    if (complete && !busy && (await ask(changeFrom(kind, credential, name, hosts, access)))) onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="credentials-form">
        <DialogHeader>
          <DialogTitle>{COPY[kind].title}</DialogTitle>
          <DialogDescription>
            {COPY[kind].text}
            {kind === 'create' && !inFile && ' No agent sees it.'}
          </DialogDescription>
        </DialogHeader>
        <form
          id="credentials-form"
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {named && <NameField value={name} onChange={setName} problem={nameProblem} />}
          {ruled && <HostsField value={hosts} onChange={setHosts} problem={hostProblem} />}
          {ruled && <AccessField value={access} onChange={setAccess} />}
          {problem && !nameProblem && !hostProblem && (
            <p role="alert" className="text-sm text-fail">
              {problem.text}
            </p>
          )}
        </form>
        <DialogFooter className="items-center">
          <p className="mr-auto text-xs text-muted-foreground">
            {kind === 'create' ? 'The next window asks for the value.' : 'You approve it in the next window.'}
          </p>
          <Button variant="outline" data-testid="credentials-form-cancel" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="credentials-form"
            disabled={!complete || busy}
            data-testid="credentials-form-submit"
          >
            Continue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface FieldProps<T> {
  value: T;
  onChange: (value: T) => void;
  problem?: string;
}

function Hint({ id, problem, children }: { id: string; problem?: string; children?: ReactNode }) {
  if (problem)
    return (
      <p id={id} role="alert" className="text-xs text-fail">
        {problem}
      </p>
    );
  return (
    <p id={id} className="text-xs text-muted-foreground">
      {children}
    </p>
  );
}

function NameField({ value, onChange, problem }: FieldProps<string>) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>Name</Label>
      <Input
        id={id}
        value={value}
        autoComplete="off"
        placeholder="Staging API"
        aria-invalid={!!problem}
        aria-describedby={`${id}-hint`}
        data-testid="credentials-name"
        onChange={(event) => onChange(event.target.value)}
      />
      <Hint id={`${id}-hint`} problem={problem}>
        Agents see this name.
      </Hint>
    </div>
  );
}

function HostsField({ value, onChange, problem }: FieldProps<string>) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>Hosts</Label>
      <Textarea
        id={id}
        value={value}
        spellCheck={false}
        autoCapitalize="off"
        placeholder="api.example.com"
        className="font-mono"
        aria-invalid={!!problem}
        aria-describedby={`${id}-hint`}
        data-testid="credentials-hosts"
        onChange={(event) => onChange(event.target.value)}
      />
      <Hint id={`${id}-hint`} problem={problem}>
        One exact name per line. Add the port if it isn’t 443, as in api.example.com:8443.
      </Hint>
    </div>
  );
}

function AccessField({ value, onChange }: FieldProps<CredentialAccess>) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>Access</Label>
      <Select value={value} onValueChange={(next) => onChange(next === 'read_write' ? 'read_write' : 'read')}>
        <SelectTrigger id={id} aria-describedby={`${id}-hint`} data-testid="credentials-access" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="read">Read only</SelectItem>
          <SelectItem value="read_write">Read and write</SelectItem>
        </SelectContent>
      </Select>
      <Hint id={`${id}-hint`}>
        {value === 'read'
          ? 'GET and HEAD requests. Some services change things on GET too.'
          : 'Every request, also ones that change or delete.'}
      </Hint>
    </div>
  );
}
