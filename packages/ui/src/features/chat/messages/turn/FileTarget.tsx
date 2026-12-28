import { FadeLabel } from '@/components/ui/fade-label';

/** A file's name, then its folder. */
export function FileTarget({ path }: { path: string }) {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return (
    <>
      <span className="sr-only">{path}</span>
      <FadeLabel aria-hidden tooltip={path} className="mf-tr-mono max-w-[calc(100%-3.5rem)] shrink-0 text-foreground">
        {path.slice(slash + 1)}
      </FadeLabel>
      {slash >= 0 && (
        <span
          aria-hidden
          className="mf-tr-mono min-w-0 overflow-hidden mask-r-from-[calc(100%-1rem)] pr-4 text-muted-foreground"
        >
          {' '}
          {path.slice(0, slash || 1)}
        </span>
      )}
    </>
  );
}
