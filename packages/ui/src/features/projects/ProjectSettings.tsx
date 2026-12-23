import { Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useProjectSettings } from './project-settings-store';

export function ProjectSettings({ projectId }: { projectId: string }) {
  const open = useProjectSettings((s) => s.open);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Project settings"
      data-testid="project-settings"
      onClick={() => open(projectId)}
    >
      <Settings2 />
    </Button>
  );
}
