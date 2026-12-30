/** One step of a turn (T1a). Agents, delegated tasks, workflows, artifacts, private drafts and HTML previews have rows of their own. */
import { memo, useMemo, type ReactNode } from 'react';
import { FileInput, GitCompare } from 'lucide-react';
import { toFileRef } from '@/lib/files/file-ref';
import { resolveToolDiff } from '@qlan-ro/mainframe-client-core/transcript/tools/shared/diff-data';
import { ToolBody } from '../../tools/bodies/ToolBody';
import { useFileBases } from '../../tools/chat-file-bases';
import { useOpenFile } from '../../tools/chat-tool-context';
import { useOpenEdit } from '../../tools/use-open-edit';
import { isTouchTranscript } from '../../transcript-density';
import { settledStatus, wasCancelled } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-status';
import { argText } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-values';
import {
  rowName,
  toolRowFacts,
  type ToolRowFacts,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-row';
import { computerRowOpens } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/computer-row';
import { toolKind } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-kind';
import type { ToolPart, TurnUnit } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { DelegateRow } from '../../orchestration/DelegateRow';
import { WorkflowRow } from '../../workflow/WorkflowRow';
import { AgentRow } from './AgentRow';
import { ArtifactDraftRow } from './ArtifactDraftRow';
import { ArtifactRow } from './ArtifactRow';
import { HtmlPreviewRow } from './HtmlPreviewRow';
import { RowAction, RowDisclosure, traceStatus } from './RowDisclosure';
import { useStepThinking } from './TurnProgress';
import { RowGlyph } from './RowGlyph';
import { useStepDuration } from './StepClock';
import { KIND_ICONS, STATUS_WORDS } from './tool-icons';
import { useTranscriptScope } from './transcript-scope';
import { useBackgroundStart } from './use-background-start';
import { useFailedOpen } from './use-failed-open';
import { useLateEnd } from './LateResults';
import type { CompletionStatus } from '@qlan-ro/mainframe-types';

export interface ToolRowProps {
  unit: TurnUnit;
  part: ToolPart;
  /** The turn the row belongs to; absent in a sub-agent's own steps. */
  turnKey?: string;
  wrapFallback?: (row: ReactNode) => ReactNode;
}

const rowOptions = () => ({ describeCommands: isTouchTranscript() });

export function useToolFacts({ unit, part }: Pick<ToolRowProps, 'unit' | 'part'>): ToolRowFacts {
  const { pendingToolIds, live, cancelled: around = false } = useTranscriptScope();
  const cancelled = wasCancelled({ ...unit, part }, around);
  return useMemo(
    () => toolRowFacts(part, settledStatus(part, pendingToolIds, live !== false, cancelled), rowOptions()),
    [part, pendingToolIds, live, cancelled],
  );
}

export function receiptText(...parts: (string | undefined)[]): string | undefined {
  return parts.filter(Boolean).join(' · ') || undefined;
}

const FILE_KINDS = new Set(['read', 'edit', 'write']);

/** A path as the project knows it. */
export function useRowTarget(part: ToolPart, facts: ToolRowFacts): { target: string; filePath?: string } {
  const bases = useFileBases();
  if (!FILE_KINDS.has(facts.kind) || !facts.target) return { target: facts.target };
  return { target: toFileRef(facts.target, bases).relative, filePath: argText(part, 'file_path') };
}

/** `diff`: the edit has a change to show; a denied one never made it. */
function FileActions({ part, kind, target, diff }: { part: ToolPart; kind: string; target: string; diff: boolean }) {
  const { openFile, revealFile } = useOpenFile();
  const openEdit = useOpenEdit(part);
  const path = argText(part, 'file_path');
  if (!path) return null;
  return (
    <>
      <RowAction
        hoverOnly
        label={`Open ${target} in the editor`}
        desktopOnly
        testId={`chat-row-open-file-${part.toolCallId}`}
        onClick={() => {
          const hunk =
            diff && (kind === 'edit' || kind === 'write')
              ? resolveToolDiff(kind === 'edit' ? 'Edit' : 'Write', part.args, part.result).hunks?.[0]
              : undefined;
          const changed = hunk?.lines.findIndex((line) => /^[+-]/.test(line)) ?? -1;
          if (hunk && changed >= 0)
            openFile(path, { source: true, line: Math.max(0, hunk.newStart + changed - 1), character: 0 });
          else openFile(path);
          revealFile(path);
        }}
      >
        <FileInput />
      </RowAction>
      {kind === 'edit' && diff && (
        <RowAction
          hoverOnly
          label={`Open ${target} in the diff editor`}
          desktopOnly
          testId={`chat-row-open-diff-${part.toolCallId}`}
          onClick={openEdit}
        >
          <GitCompare />
        </RowAction>
      )}
    </>
  );
}

function Receipt({ facts, duration }: { facts: ToolRowFacts; duration?: string }) {
  if (facts.diff)
    return (
      <>
        <span className="text-mf-tr-ok">+{facts.diff.added}</span>{' '}
        <span className="text-mf-tr-del">−{facts.diff.removed}</span>
        {duration && ` · ${duration}`}
      </>
    );
  return <>{receiptText(facts.receipt, duration)}</>;
}

const LATE_STATUS = { completed: 'success', failed: 'failed', stopped: 'stopped' } as const;
const LATE_RECEIPT: Record<CompletionStatus, string> = {
  completed: 'finished in the background',
  failed: 'failed in the background',
  stopped: 'stopped in the background',
};

/** A command that went on in the background after its call returned, as its end says it ended. */
function lateEnded(call: ToolRowFacts, end: CompletionStatus): ToolRowFacts {
  return { ...call, status: LATE_STATUS[end], receipt: LATE_RECEIPT[end] };
}

const REQUEST_VERBS: Partial<Record<ToolRowFacts['kind'], string>> = {
  shell: 'Run',
  read: 'Read',
  edit: 'Edit',
  write: 'Write',
  grep: 'Search',
  glob: 'Find',
  list: 'List',
  fetch: 'Fetch',
  'web-search': 'Search the web',
  computer: 'Use',
};

export function useToolRowPresentation({ unit, part }: Pick<ToolRowProps, 'unit' | 'part'>) {
  const raw = useToolFacts({ unit, part });
  const call =
    raw.status === 'awaiting-approval'
      ? { ...raw, verb: REQUEST_VERBS[raw.kind] ?? 'Call' }
      : raw.status === 'success' && raw.receipt
        ? { ...raw, receipt: raw.receipt.replace(/^(exit 0|\d+ lines?)$| · \d+ lines?$/, '') }
        : raw;
  const startedAt = useBackgroundStart(part.toolCallId);
  const end = useLateEnd(part.toolCallId);
  const facts: ToolRowFacts =
    startedAt !== undefined
      ? { ...toolRowFacts(part, 'running', rowOptions()), receipt: call.receipt, timing: { startedAt } }
      : end
        ? lateEnded(call, end)
        : call;
  const { status, kind } = facts;
  const duration = useStepDuration({ ...facts, minimumMs: 10000, running: status === 'running' });
  const { target, filePath } = useRowTarget(part, facts);
  const hasReceipt = Boolean(facts.diff || facts.receipt || duration);
  return {
    facts,
    filePath,
    duration,
    presentation: {
      name: rowName({ ...facts, target }),
      statusWord: STATUS_WORDS[status],
      status: traceStatus(status),
      icon: <RowGlyph icon={KIND_ICONS[kind]} status={status} />,
      verb: facts.verb,
      target,
      mono: facts.mono,
      where: facts.where,
      receipt: hasReceipt && <Receipt facts={facts} duration={duration} />,
    },
  };
}

function StandardRow({ unit, part, turnKey }: ToolRowProps) {
  const { thinking, ...thinkingProps } = useStepThinking(unit.key);
  const { facts, filePath, presentation } = useToolRowPresentation({ unit, part });
  const { kind, status } = facts;
  const failedOpen = useFailedOpen(turnKey, part.toolCallId, unit.key, unit.messageId);
  return (
    <RowDisclosure
      rowKey={unit.key}
      testId={`chat-row-${part.toolCallId}`}
      {...presentation}
      name={thinking ? 'Thinking' : presentation.name}
      {...thinkingProps}
      actions={
        !thinking && FILE_KINDS.has(kind) ? (
          <FileActions part={part} kind={kind} target={presentation.target} diff={status !== 'denied'} />
        ) : undefined
      }
      defaultOpen={failedOpen}
      filePath={filePath}
      output
      tool={part.toolName}
      anchor={{ 'data-activity-id': part.toolCallId }}
    >
      {(kind !== 'computer' || computerRowOpens(part, status)) && <ToolBody part={part} status={status} />}
    </RowDisclosure>
  );
}

export const ToolRow = memo(function ToolRow(props: ToolRowProps) {
  switch (toolKind(props.part.toolName)) {
    case 'subagent':
      return <AgentRow {...props} />;
    case 'delegate':
      return <DelegateRow {...props} />;
    case 'workflow':
      return <WorkflowRow {...props} />;
    case 'artifact':
      return <ArtifactRow {...props} />;
    case 'html-preview':
      return <HtmlPreviewRow {...props} />;
    case 'artifact-draft':
      return <ArtifactDraftRow {...props} />;
    default:
      return <StandardRow {...props} />;
  }
});
