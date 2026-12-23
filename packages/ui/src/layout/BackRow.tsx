import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** The first row of every sidebar list but the projects: back to them. */
export function BackRow({ onClick, autoFocus }: { onClick: () => void; autoFocus?: boolean }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      autoFocus={autoFocus}
      data-testid="sidebar-back"
      className="mx-2 mt-1 shrink-0 justify-start gap-2 px-1.5 text-muted-foreground"
      onClick={onClick}
    >
      <ArrowLeft />
      All projects
    </Button>
  );
}
