/** An action's own form: which action it is, its inputs, its login and what to do when it fails. */
import { buildVariableNamespace, textToRefs } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/segmented';
import type { ActionCatalogEntry, RunActionStep } from '../contract';
import type { TokenDescriptor } from '../domain/tokens';
import { StepMenu } from '../editor/AddStepMenu';
import { gap } from '../editor/issue-focus';
import type { StepChoice } from '../editor/new-step';
import { actionLook } from './action-look';
import { asActionParamsSchema, credentialTarget, singlePart } from './action-fields';
import { AutoForm } from './AutoForm';
import { CommandPreview } from './CommandPreview';
import { CredentialConnect } from './CredentialConnect';
import { FailureToggle } from './FailureToggle';
import { FieldRow } from './FieldRow';
import { MoreOptions } from './MoreOptions';

export interface ActionConfigProps {
  step: RunActionStep;
  onChange: (next: RunActionStep) => void;
  tokens: TokenDescriptor[];
  catalog: ActionCatalogEntry[];
  /** Another action, or another kind of step, takes this one's place. */
  onReplace: (choice: StepChoice) => void;
  inLoop: boolean;
  testId: string;
}

const OUTPUT_AS_OPTIONS: Array<{ id: NonNullable<RunActionStep['outputAs']>; label: string }> = [
  { id: 'text', label: 'Text' },
  { id: 'lines', label: 'Lines' },
];

export function ActionConfig({ step, onChange, tokens, catalog, onReplace, inLoop, testId }: ActionConfigProps) {
  const action = catalog.find((a) => a.id === step.actionId);
  const menu = { catalog, inLoop, current: step.actionId, onPick: onReplace, testId: `${testId}-change` };

  if (!action) {
    return (
      <StepMenu {...menu}>
        <Button variant="outline" data-testid={menu.testId} {...gap(true)}>
          Choose an action
        </Button>
      </StepMenu>
    );
  }

  const schema = asActionParamsSchema(action);
  const isRunCommand = action.id === 'run_command';
  const { icon: HeaderIcon } = actionLook(action.id);

  return (
    <div className="flex flex-col gap-3">
      <div data-testid={`${testId}-header`} className="-ml-7 flex items-center gap-3">
        <HeaderIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 text-body font-medium text-foreground">{action.title}</span>
        <StepMenu {...menu}>
          <Button variant="outline" size="xs" data-testid={menu.testId}>
            Change
          </Button>
        </StepMenu>
      </div>

      <AutoForm
        schema={schema}
        params={step.params}
        onChange={(params) => onChange({ ...step, params })}
        tokens={tokens}
        testId={`${testId}-form`}
      />

      {action.auth === 'token' && (
        <CredentialConnect
          {...credentialTarget(action, step)}
          onChange={(credential) => onChange({ ...step, credential })}
          testId={`${testId}-credential`}
        />
      )}

      {schema.hasOutputAs && (
        <FieldRow label="Treat output as">
          <Segmented
            label="Treat output as"
            className="self-start"
            value={step.outputAs ?? 'text'}
            onChange={(outputAs) => onChange({ ...step, outputAs })}
            options={OUTPUT_AS_OPTIONS.map((option) => ({ ...option, testId: `${testId}-outputas-${option.id}` }))}
          />
        </FieldRow>
      )}

      {isRunCommand && (
        <CommandPreview
          script={textToRefs(singlePart(step.params.script ?? []), buildVariableNamespace(tokens))}
          testId={`${testId}-preview`}
        />
      )}

      <MoreOptions testId={`${testId}-more`}>
        <FailureToggle
          keepGoing={!!step.keepGoing}
          onChange={(keepGoing) => onChange({ ...step, keepGoing })}
          testId={`${testId}-keepgoing`}
        />
      </MoreOptions>
    </div>
  );
}
