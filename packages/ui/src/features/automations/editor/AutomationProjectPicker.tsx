import { FolderOpen } from 'lucide-react';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import type { Projects } from './TriggerLabel';

export interface AutomationProjectPickerProps {
  projects: Projects;
  /** The project list has loaded, so a project that is not in it is gone. */
  listed?: boolean;
  value: string | null;
  onChange: (value: string | null) => void;
}

export function AutomationProjectPicker({ projects, listed, value, onChange }: AutomationProjectPickerProps) {
  const known = value === null || projects.some(({ id }) => id === value);
  if (known ? projects.length === 0 || (projects.length === 1 && value !== null) : !listed) return null;
  return (
    <div className="flex max-w-full items-center gap-2">
      in
      <Select value={value ?? 'all'} onValueChange={(id) => onChange(id === 'all' ? null : id)}>
        <SelectTrigger size="sm" aria-label="Project" data-testid="automations-editor-project" className="max-w-48">
          <span className="flex min-w-0 items-center gap-1.5">
            <FolderOpen className="text-muted-foreground" aria-hidden />
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent className="w-auto max-w-72 min-w-(--radix-select-trigger-width)">
          <SelectItem value="all" data-testid="automations-editor-project-all">
            All projects
          </SelectItem>
          {!known && <SelectItem value={value}>Unknown project</SelectItem>}
          {projects.map(({ id, name }) => (
            <SelectItem key={id} value={id} data-testid={'automations-editor-project-' + id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
