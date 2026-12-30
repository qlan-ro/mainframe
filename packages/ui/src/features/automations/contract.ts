/**
 * Automations v2 — the UI's single import surface for wire types.
 *
 * The plan's original TEMP-mirror step (duplicate the shapes locally, then
 * swap to `@qlan-ro/mainframe-types` in Phase 6) is obsolete: the Node lane
 * already landed the canonical types there (see
 * docs/plans/2026-07-12-automations-v2-contract.md §1). This file is a thin,
 * intentional re-export — every automations UI module imports from here,
 * never from `@qlan-ro/mainframe-types` directly, so a future reshuffle of
 * the upstream package only touches this one file.
 */
export { TOKEN_STEP_TRIGGER, TOKEN_STEP_BUILTIN, TOKEN_STEP_CURRENT, EXECUTION_MODES } from '@qlan-ro/mainframe-types';
export type {
  ExecutionMode,
  TokenRef,
  ChipPart,
  ChipText,
  AutomationExpectedOutput,
  AskAgentStep,
  AutomationFormField,
  AskMeStep,
  RunActionStep,
  NotifyStep,
  SetVariableStep,
  WaitStep,
  Comparator,
  ConditionRow,
  IfBlock,
  RepeatBlock,
  LoopBlock,
  RetryBlock,
  ParallelBlock,
  BreakStep,
  AutomationStep,
  SchedulePattern,
  ScheduleTrigger,
  AutomationEventName,
  EventTrigger,
  WebhookTrigger,
  WebhookRegistration,
  AutomationTrigger,
  AutomationDefinition,
  AutomationScope,
  AutomationSummary,
  AutomationCreateInput,
  AutomationRunStatus,
  AutomationRunTriggerKind,
  AutomationRunSummary,
  AutomationLateStart,
  AutomationMissReason,
  AutomationNews,
  AutomationNewsAnswer,
  AutomationStepStatus,
  AutomationSentField,
  AutomationSentPart,
  AutomationTimelineEntry,
  AutomationInteractionStatus,
  AutomationInteractionSummary,
  ActionOutputType,
  ActionFieldControl,
  ActionField,
  ActionCatalogEntry,
  DaemonEvent,
} from '@qlan-ro/mainframe-types';
