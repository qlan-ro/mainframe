export function saveErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Save failed';
}

/** The line under a field whose last change did not reach the daemon. */
export function SaveError({ message, id }: { id?: string; message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-xs text-fail">
      Not saved. {message}
    </p>
  );
}
