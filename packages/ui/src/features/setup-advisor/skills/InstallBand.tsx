/**
 * InstallBand — source field, Install button, and the skill picker underneath:
 * the way in for a repository the registry doesn't list.
 *
 * The probe runs on blur and on Enter, never on keystroke: it spawns a CLI
 * process, so a debounce would still fire on every pause in typing. The source
 * is validated against the daemon's own rules first, so a rejected source
 * never reaches a process.
 *
 * Scope is asked on the Install button, the same way a list row asks it, so
 * there is one place to learn the question rather than two.
 */
import { FieldMessage } from '@/components/ui/field-feedback';
import { useState } from 'react';
import type { SkillsCliScope } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { SkillPicker } from './SkillPicker';
import { SCOPE_LABEL } from './scope-label';
import { useSkillsCliStore } from './use-skills-cli-store';
import { validateSkillsSource } from './validate-source';

interface InstallBandProps {
  projectId: string;
  adapterId?: string;
}

export function InstallBand({ projectId, adapterId }: InstallBandProps) {
  const [source, setSource] = useState('');
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [manualName, setManualName] = useState('');
  const [scopeOpen, setScopeOpen] = useState(false);

  const probing = useSkillsCliStore((s) => s.probing);
  const probe = useSkillsCliStore((s) => s.probe);
  const probeError = useSkillsCliStore((s) => s.probeError);
  const installing = useSkillsCliStore((s) => s.installing);
  const runProbe = useSkillsCliStore((s) => s.runProbe);
  const install = useSkillsCliStore((s) => s.install);

  const names = probe?.status === 'unparseable' ? [manualName.trim()].filter(Boolean) : selected;
  const canInstall = !installing && !probing && sourceError === null && source.trim().length > 0 && names.length > 0;

  const needed = source.trim() ? 'Choose a skill first' : 'Enter a source first';
  const missing = canInstall || probing || sourceError ? undefined : needed;

  function editSource(value: string) {
    setSource(value);
    setSourceError(null);
    setSelected([]);
    setManualName('');
  }

  function probeSource() {
    const trimmed = source.trim();
    if (trimmed.length === 0) return;
    const invalid = validateSkillsSource(trimmed);
    if (invalid) {
      setSourceError(invalid);
      return;
    }
    setSourceError(null);
    void runProbe(projectId, trimmed, adapterId);
  }

  function toggle(name: string) {
    setSelected((prev) => (prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]));
  }

  async function submit(scope: SkillsCliScope) {
    setScopeOpen(false);
    const ok = await install(projectId, source.trim(), names, scope, adapterId);
    if (!ok) return;
    setSource('');
    setSelected([]);
    setManualName('');
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          data-testid="skills-section-source"
          className="min-w-[160px] flex-1 font-mono text-xs"
          value={source}
          disabled={installing}
          placeholder="owner/repo"
          aria-label="Skill source"
          onChange={(e) => editSource(e.target.value)}
          onBlur={probeSource}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            probeSource();
          }}
        />
        {/* Same question SkillAction's row menu asks, so it is the same
            DropdownMenu — a floating list of actions is never a Popover. */}
        <DropdownMenu open={scopeOpen} onOpenChange={setScopeOpen}>
          <DropdownMenuTrigger asChild disabled={!canInstall}>
            <Button
              type="button"
              size="sm"
              data-testid="skills-section-install"
              busy={installing}
              disabled={!canInstall}
              disabledReason={missing}
            >
              Install
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent data-testid="skills-section-install-scope" className="w-40" align="end">
            <DropdownMenuGroup>
              {(['project', 'global'] as const).map((scope) => (
                <DropdownMenuItem
                  key={scope}
                  data-testid={`skills-section-install-scope-${scope}`}
                  onSelect={() => void submit(scope)}
                >
                  {SCOPE_LABEL[scope]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {sourceError ? (
        <div data-testid="skills-section-source-error">
          <FieldMessage error={sourceError} />
        </div>
      ) : (
        <FieldMessage help="owner/repo, or a GitHub or GitLab address." />
      )}

      <SkillPicker
        probing={probing}
        onProbeAgain={probeSource}
        probe={probe}
        probeError={probeError}
        selected={selected}
        onToggle={toggle}
        manualName={manualName}
        onManualNameChange={setManualName}
        disabled={installing}
      />
    </div>
  );
}
