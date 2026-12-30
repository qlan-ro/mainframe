/** One offered answer's text, shared by the live question gate and its frozen record. */
import { QuestionnaireChoiceDescription } from '@/components/ui/questionnaire';
import { cn } from '@/lib/utils';
import { visibleLine, visibleText } from './visible-text';

/** The suffix a model marks its preferred option with; it shows as a tag (G4). */
const RECOMMENDED = /\s*\(Recommended\)$/i;

export const isRecommended = (label: string): boolean => RECOMMENDED.test(label);

export function QuestionChoiceText({
  label,
  description,
  testId,
  frozen = false,
  chosen = false,
}: {
  label: string;
  description?: string;
  testId: string;
  frozen?: boolean;
  /** A frozen answer the viewer gave. */
  chosen?: boolean;
}) {
  const recommended = isRecommended(label);
  return (
    <>
      <span
        className={cn(
          'text-row/[20.55px] font-medium',
          frozen && !chosen ? 'text-muted-foreground' : 'text-foreground',
        )}
      >
        {visibleLine(label.replace(RECOMMENDED, ''))}
        {recommended && (
          <span
            data-testid={`${testId}-recommended`}
            className={cn('ml-1.5 text-xs', frozen ? 'text-muted-foreground' : 'text-accent-ink')}
          >
            Recommended
          </span>
        )}
      </span>
      {description && <QuestionnaireChoiceDescription>{visibleText(description)}</QuestionnaireChoiceDescription>}
    </>
  );
}
