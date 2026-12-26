export function saveErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Save failed';
}

/** The line under a field whose last change did not reach the daemon. */
export function SaveError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-xs text-fail">
      Not saved. {message}
    </p>
  );
}
