/**
 * A question the agent asked (T1g). It is asked through the Questionnaire gate
 * above the composer; what stays in the transcript, where it was asked, is the
 * same Questionnaire frozen: every question and its options, the answers
 * chosen, the viewer's own words, the note, and any question left open.
 */
import { useTranscriptScope, type TranscriptScope } from '../../messages/turn/transcript-scope';
import {
  resolveToolStatus,
  settledStatus,
  wasCancelled,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import type { ToolPart, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { FrozenQuestionnaire } from './FrozenQuestionnaire';
import {
  NOT_ANSWERED,
  NOT_RECORDED,
  questionFailed,
  questionRecords,
  replyOf,
} from '@qlan-ro/mainframe-client-core/transcript/tools/markers/question-record';

/** The CLI's replies when nothing was answered. */
const SKIPPED = 'User skipped the question';
const NONE_ANSWERED = 'The user did not answer the questions.';

/**
 * How a question with no decoded answer stands. A skip or a refusal says the
 * viewer answered nothing; any other result is an answer nothing could read.
 * Without a result, only a live turn or a pending request still waits.
 */
function openStatus(part: ToolPart, scope: TranscriptScope, presentation: TurnUnit['presentation']): string {
  const reply = replyOf(part).trim();
  if (reply === SKIPPED) return 'Skipped';
  if (reply === NONE_ANSWERED || reply === 'The user declined to answer.') return NOT_ANSWERED;
  if (resolveToolStatus(part, new Set()) === 'denied') return NOT_ANSWERED;
  if (questionFailed(part)) return 'Interrupted, not answered';
  if (part.result !== undefined) return NOT_RECORDED;
  const status = settledStatus(
    part,
    scope.pendingToolIds,
    scope.live !== false,
    wasCancelled({ part, presentation }, scope.cancelled === true),
  );
  if (status === 'running' || status === 'awaiting-approval') return 'Waiting for your answer';
  return status === 'stopped' ? 'Stopped, not answered' : NOT_ANSWERED;
}

/** "Answered: …", or what it still waits on when nothing is answered yet. */
function cardLabel(records: ReturnType<typeof questionRecords>): string {
  const titles = records.map(({ question }) => question.question).join(' · ');
  const allOpen = records.length > 0 && records.every(({ status }) => status !== undefined);
  return `${allOpen ? records[0]!.status : 'Answered'}: ${titles}`;
}

export function QuestionCard({ unit, part }: { unit?: TurnUnit; part: ToolPart }) {
  const scope = useTranscriptScope();
  const status = openStatus(part, scope, unit?.presentation);
  if (scope.pendingToolIds.has(part.toolCallId) && status === 'Waiting for your answer') return null;
  const records = questionRecords(part, status);
  if (records.length === 0) return null;
  return <FrozenQuestionnaire records={records} label={cardLabel(records)} activityId={part.toolCallId} />;
}
