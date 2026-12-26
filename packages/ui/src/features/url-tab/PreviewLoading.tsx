import { Spinner } from '@/components/ui/spinner';
export function PreviewLoading() {
  return (
    <div
      role="status"
      aria-label="Loading document"
      className="absolute inset-0 grid place-items-center bg-background text-muted-foreground"
    >
      <Spinner aria-hidden />
    </div>
  );
}
