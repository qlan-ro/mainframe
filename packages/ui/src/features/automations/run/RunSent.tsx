/** What a failed action sent, field by field. A value that was not there is marked, with where it should have come from. */
import { Button } from '@/components/ui/button';
import type { AutomationSentField, AutomationSentPart, AutomationStep } from '../contract';
import { TOKEN_STEP_CURRENT, TOKEN_STEP_TRIGGER } from '../contract';
import { findStepById, stepLabel } from '../domain/tokens';
import type { RunRowContext } from './RunStepRow';

interface Props {
  sent: AutomationSentField[];
  /** Null when the step was deleted since the run. */
  step: AutomationStep | null;
  context: RunRowContext;
  id: string;
}

type Missing = Exclude<AutomationSentPart, string>['empty'];

function titleOf(actionId: string | undefined): string {
  if (actionId === 'run_command') return 'What the step ran';
  return actionId?.startsWith('files.') ? 'What the step used' : 'What the step sent';
}

export function RunSent({ sent, step, context, id }: Props) {
  const actionId = step?.kind === 'run_action' ? step.actionId : undefined;
  const fields = context.catalog.find((action) => action.id === actionId)?.fields ?? [];
  const place = (key: string) => {
    const index = fields.findIndex((field) => field.key === key);
    return index < 0 ? fields.length : index;
  };
  const title = titleOf(actionId);
  const pass = id.includes('#') ? id.slice(id.indexOf('#')) : '';
  return (
    <section data-testid={`${id}-sent`} aria-label={title} className="my-2">
      <h4 className="mb-1.5 text-label font-medium text-muted-foreground">{title}</h4>
      <dl className="divide-y divide-border rounded-md border border-border text-body">
        {[...sent]
          .sort((a, b) => place(a.key) - place(b.key))
          .map(({ key, parts }) => (
            <div key={key} className="grid grid-cols-[minmax(4rem,7rem)_minmax(0,1fr)] gap-3 px-3 py-2">
              <dt className="wrap-anywhere text-muted-foreground">{fields[place(key)]?.label ?? key}</dt>
              <dd>
                <Value parts={parts} />
                {missingOf(parts).map((missing) => (
                  <Source key={`${missing.stepId} ${missing.name}`} missing={missing} context={context} pass={pass} />
                ))}
              </dd>
            </div>
          ))}
      </dl>
    </section>
  );
}

function missingOf(parts: AutomationSentPart[]): Missing[] {
  const all = parts.flatMap((part) => (typeof part === 'string' ? [] : part.empty));
  return all.filter((one, i) => all.findIndex((o) => o.stepId === one.stepId && o.name === one.name) === i);
}

const Value = ({ parts }: { parts: AutomationSentPart[] }) => (
  <div className="max-h-60 overflow-auto font-mono whitespace-pre-wrap wrap-anywhere">
    {parts.map((part, i) =>
      typeof part === 'string' ? (
        part
      ) : (
        <span key={i} className="mx-0.5 rounded-sm border border-dashed border-fail px-1 font-medium text-fail">
          empty
        </span>
      ),
    )}
  </div>
);

/** `pass` is the end of a row's id inside a block, as in `#2`. A step around the block has none. */
function Source({
  missing: { stepId, name },
  context,
  pass,
}: {
  missing: Missing;
  context: RunRowContext;
  pass: string;
}) {
  const steps = context.definition?.steps ?? [];
  const step = findStepById(steps, stepId);
  const number = steps.findIndex((s) => s.id === stepId) + 1;
  const isAgent = step?.kind === 'ask_agent';
  const row = 'automations-run-step-' + stepId;
  return (
    <p className="mt-1">
      <span className="font-mono">{name}</span> should come from{' '}
      {step ? (
        <Button
          variant="link"
          className="inline h-auto p-0 text-body"
          onClick={() => {
            const target = document.getElementById(row + pass) ?? document.getElementById(row);
            target?.scrollIntoView({ block: 'nearest' });
            target?.querySelector('button')?.focus();
          }}
        >
          {number > 0 && `step ${number}, `}
          {stepLabel(step, context.catalog)}
        </Button>
      ) : (
        elsewhere(stepId)
      )}
      , but {isAgent ? 'its answer has' : 'it gave'} no value with that name.
    </p>
  );
}

function elsewhere(stepId: string): string {
  if (stepId === TOKEN_STEP_TRIGGER) return 'what started the run';
  return stepId === TOKEN_STEP_CURRENT ? 'the current item' : 'a step that is gone';
}
