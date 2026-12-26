/** Above the page and not on it: the native page view covers everything drawn in its place. */
export function PickHint({ testId }: { testId: string }) {
  return (
    <p
      role="status"
      data-testid={testId}
      className="shrink-0 border-b border-border px-3 py-1.5 text-xs text-muted-foreground"
    >
      Click an element or drag over an area. <kbd className="font-sans text-foreground">↵</kbd> adds the whole page,{' '}
      <kbd className="font-sans text-foreground">esc</kbd> ends.
    </p>
  );
}
