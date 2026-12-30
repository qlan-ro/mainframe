import type { ReactNode } from 'react';
import { XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useProjectsStore } from '@/store/projects';
import { FadeLabel } from '@/components/ui/fade-label';

export function useLibraryTitle(projectId: string) {
  const name = useProjectsStore((s) => s.projects.find((p) => p.id === projectId)?.name);
  return name ? `Artifacts · ${name}` : 'Artifacts';
}

interface Props {
  projectId: string;
  onClose: () => void;
  children?: ReactNode;
}

/** The library's title row. The dialog draws it too while the library itself loads. */
export function LibraryHeader({ projectId, onClose, children }: Props) {
  const title = useLibraryTitle(projectId);
  return (
    <header className="flex min-h-13 shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
      <h2 className="flex min-w-0 flex-1 text-title font-semibold">
        <FadeLabel>{title}</FadeLabel>
      </h2>
      {children}
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Close artifacts"
        data-testid="artifact-library-close"
        onClick={onClose}
      >
        <XIcon />
      </Button>
    </header>
  );
}
