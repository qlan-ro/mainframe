import { FieldMessage } from '@/components/ui/field-feedback';

export function saveErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Save failed';
}

/** The line under a field whose last change did not reach the daemon. */
export function SaveError({ message, id }: { id?: string; message: string | null | undefined }) {
  if (!message) return null;
  return <FieldMessage id={id} error={`Not saved. ${message}`} />;
}
