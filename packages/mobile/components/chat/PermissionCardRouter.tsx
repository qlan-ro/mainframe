import type { QuestionAnswers } from './AskUserQuestionCard';
import type { ControlRequest, ControlUpdate, PermissionOption } from '@qlan-ro/mainframe-types';
import { PermissionCard } from './PermissionCard';
import { AskUserQuestionCard } from './AskUserQuestionCard';
import { PlanApprovalCard } from './PlanApprovalCard';

interface PermissionCardRouterProps {
  request: ControlRequest;
  onRespond: (
    behavior: 'allow' | 'deny',
    alwaysAllow?: ControlUpdate[],
    overrideInput?: Record<string, unknown>,
    message?: string,
    executionMode?: string,
    clearContext?: boolean,
    questionAnswers?: QuestionAnswers,
  ) => void;
  /** The facade's offered options for the plain permission card; the rich cards answer without one. */
  options?: PermissionOption[];
  onSelectOption?: (option: PermissionOption) => void;
  adapterId?: string;
  projectDir?: string;
}

export function PermissionCardRouter({
  request,
  onRespond,
  options,
  onSelectOption,
  adapterId,
  projectDir,
}: PermissionCardRouterProps) {
  switch (request.toolName) {
    case 'AskUserQuestion':
      return <AskUserQuestionCard request={request} onRespond={onRespond} />;
    case 'ExitPlanMode':
      return <PlanApprovalCard request={request} onRespond={onRespond} />;
    default:
      return (
        <PermissionCard
          request={request}
          onRespond={onRespond}
          options={options}
          onSelectOption={onSelectOption}
          adapterId={adapterId}
          projectDir={projectDir}
        />
      );
  }
}
