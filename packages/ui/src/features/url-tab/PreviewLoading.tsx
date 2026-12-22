import { Loader2 } from 'lucide-react';

export function PreviewLoading() {
  return (
    <div
      role="status"
      aria-label="Loading document"
      className="absolute inset-0 grid place-items-center bg-background text-muted-foreground"
    >
      <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />
    </div>
  );
}
