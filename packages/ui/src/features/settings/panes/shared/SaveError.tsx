import { FieldMessage } from '@/components/ui/field-feedback';

export function saveErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Save failed';
}

interface SaveErrorProps {
  id?: string;
  message: string | null | undefined;
  /** What stayed as it was, such as "still on". */
  kept?: string;
}

/** The line under a field whose last change did not reach the daemon. */
export function SaveError({ message, kept, id }: SaveErrorProps) {
  if (!message) return null;
  return <FieldMessage id={id} error={`Not saved${kept ? `, ${kept}` : ''}. ${message}`} />;
}
