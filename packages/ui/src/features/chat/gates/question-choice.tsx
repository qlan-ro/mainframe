/** One offered answer's text, shared by the live question gate and its frozen record. */
import { QuestionnaireChoiceDescription } from '@/components/ui/questionnaire';
import { visibleLine, visibleText } from './visible-text';

/** The suffix a model marks its preferred option with; it shows as a tag (G4). */
const RECOMMENDED = /\s*\(Recommended\)$/i;

export function QuestionChoiceText({
  label,
  description,
  testId,
}: {
  label: string;
  description?: string;
  testId: string;
}) {
  const recommended = RECOMMENDED.test(label);
  return (
    <>
      <span className="text-row/[20.55px] font-medium text-foreground">
        {visibleLine(label.replace(RECOMMENDED, ''))}
        {recommended && (
          <span data-testid={`${testId}-recommended`} className="ml-1.5 text-xs text-accent-ink">
            Recommended
          </span>
        )}
      </span>
      {description && <QuestionnaireChoiceDescription>{visibleText(description)}</QuestionnaireChoiceDescription>}
    </>
  );
}
