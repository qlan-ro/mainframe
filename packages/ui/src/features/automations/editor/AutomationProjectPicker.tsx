import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import type { Projects } from './TriggerLabel';

export interface AutomationProjectPickerProps {
  projects: Projects;
  value: string | null;
  onChange: (value: string | null) => void;
}
export function AutomationProjectPicker({ projects, value, onChange }: AutomationProjectPickerProps) {
  if (!projects.length || (projects.length === 1 && projects[0]?.id === value)) return null;
  return (
    <div className="flex max-w-full items-center gap-2">
      in
      <Select value={value ?? 'all'} onValueChange={(id) => onChange(id === 'all' ? null : id)}>
        <SelectTrigger aria-label="Project" data-testid="automations-editor-project" className="max-w-40">
          <SelectValue placeholder="Unknown project" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all" data-testid="automations-editor-project-all">
            All projects
          </SelectItem>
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
