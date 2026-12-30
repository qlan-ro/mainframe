import { Segmented } from '@/components/ui/segmented';
import { FadeLabel } from '@/components/ui/fade-label';
import { useState } from 'react';
import type { CreateExternalMcpClient, ExecutionMode, ExternalMcpAccess, Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { PERMISSION_MODES } from '@/features/chat/composer/config-toolbar/permission-modes';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface Props {
  projects: Project[];
  busy: boolean;
  error?: string;
  onCreate: (input: CreateExternalMcpClient) => Promise<void>;
}

export function ClientForm({ projects, busy, error, onCreate }: Props) {
  const [name, setName] = useState('');
  const [access, setAccess] = useState<ExternalMcpAccess>('read');
  const [mode, setMode] = useState<ExecutionMode>('default');
  const [answerPrompts, setAnswerPrompts] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <form
      className="flex flex-col gap-4"
      data-testid="external-clients-form"
      onSubmit={(e) => {
        e.preventDefault();
        void onCreate({
          name: name.trim(),
          projectIds: selected,
          access,
          maxPermissionMode: mode,
          answerPrompts: access === 'control' && answerPrompts,
        });
      }}
    >
      <ClientName error={error} name={name} setName={setName} busy={busy} />
      <ClientPermissions access={access} setAccess={setAccess} mode={mode} setMode={setMode} busy={busy} />
      {access === 'control' && <PromptAnswers checked={answerPrompts} setChecked={setAnswerPrompts} busy={busy} />}
      <ProjectChoices projects={projects} selected={selected} setSelected={setSelected} busy={busy} />
      <Button
        type="submit"
        className="self-start"
        busy={busy}
        error={error}
        disabledReason={
          !name.trim() ? 'Give the client a name first' : !selected.length ? 'Choose a project first' : undefined
        }
        data-testid="external-clients-add"
      >
        Add client
      </Button>
    </form>
  );
}

interface PermissionProps {
  access: ExternalMcpAccess;
  setAccess: (v: ExternalMcpAccess) => void;
  mode: ExecutionMode;
  setMode: (v: ExecutionMode) => void;
  busy: boolean;
}
const ACCESS = [
  { id: 'read', label: 'Read only', testId: 'external-clients-access-read' },
  { id: 'control', label: 'Control sessions', testId: 'external-clients-access-control' },
] as const;

function ClientPermissions({ access, setAccess, mode, setMode, busy }: PermissionProps) {
  return (
    <div className="grid gap-3">
      <div className="grid gap-2">
        <span className="text-sm font-medium">Access</span>
        <Segmented
          label="Access"
          options={ACCESS}
          value={access}
          onChange={setAccess}
          disabled={busy}
          className="justify-self-start"
          testId="external-clients-access"
        />
      </div>
      {access === 'control' && <PermissionCeiling mode={mode} setMode={setMode} busy={busy} />}
    </div>
  );
}

function ClientName({
  name,
  setName,
  busy,
  error,
}: {
  error?: string;
  name: string;
  setName: (v: string) => void;
  busy: boolean;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="external-client-name">Client name</Label>
      <Input
        id="external-client-name"
        value={name}
        maxLength={80}
        help={error ? undefined : 'Use up to 80 characters.'}
        placeholder="Codex Voice"
        disabled={busy}
        onChange={(e) => setName(e.target.value)}
        data-testid="external-clients-name"
      />
    </div>
  );
}

interface ProjectProps {
  projects: Project[];
  selected: string[];
  setSelected: React.Dispatch<React.SetStateAction<string[]>>;
  busy: boolean;
}
function ProjectChoices({ projects, selected, setSelected, busy }: ProjectProps) {
  return (
    <fieldset className="grid min-w-0 gap-2" disabled={busy}>
      <legend className="mb-2 text-sm font-medium">Projects</legend>
      {projects.length === 0 && <p className="text-sm text-muted-foreground">Add a project to Mainframe first.</p>}
      <div className="grid max-h-48 gap-1 overflow-y-auto">
        {projects.map((p) => (
          <label key={p.id} className="flex min-h-9 items-center gap-2 text-sm">
            <Checkbox
              checked={selected.includes(p.id)}
              data-testid={`external-clients-project-${p.id}`}
              onCheckedChange={(checked) =>
                setSelected((ids) => (checked === true ? [...ids, p.id] : ids.filter((id) => id !== p.id)))
              }
            />
            <FadeLabel>{p.name}</FadeLabel>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function PromptAnswers({
  checked,
  setChecked,
  busy,
}: {
  checked: boolean;
  setChecked: (v: boolean) => void;
  busy: boolean;
}) {
  return (
    <div className="grid gap-2">
      <label className="flex min-h-9 items-center gap-2 text-sm">
        <Checkbox
          checked={checked}
          disabled={busy}
          data-testid="external-clients-answer-prompts"
          onCheckedChange={(value) => setChecked(value === true)}
        />
        <span>Answer prompts</span>
      </label>
      <p className="text-sm text-muted-foreground">
        Can approve or deny permission prompts once, answer questions and approve plans. Without this, prompts stay in
        Mainframe.
      </p>
    </div>
  );
}

function PermissionCeiling({ mode, setMode, busy }: Pick<PermissionProps, 'mode' | 'setMode' | 'busy'>) {
  return (
    <div className="grid gap-2">
      <Label htmlFor="external-client-mode">Maximum permission level</Label>
      <Select
        value={mode}
        onValueChange={(v) => {
          const m = PERMISSION_MODES.find((m) => m.id === v);
          if (m) setMode(m.id);
        }}
        disabled={busy}
      >
        <SelectTrigger id="external-client-mode" data-testid="external-clients-mode">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PERMISSION_MODES.map((m) => (
            <SelectItem key={m.id} value={m.id}>
              {m.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-sm text-muted-foreground">Can start, message, stop and configure sessions up to this level.</p>
    </div>
  );
}
