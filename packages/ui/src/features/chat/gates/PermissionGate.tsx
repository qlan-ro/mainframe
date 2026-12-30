import { chordHint } from '@/features/shortcuts/chord-hint';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { pathWithin } from '@/lib/files/file-ref';
import { useWorkingFolder } from '../tools/chat-file-bases';
import { editsText, EditStats, RequestedEdits } from './RequestedEdits';
import { editsTitle, requestedEdits, visibleEdits, type RequestedEdit } from './requested-edits';
import { hasHiddenDetails } from './hidden-details';
import { requestSummary } from './request-summary';
import { folderWarning, RequestedFolder, requestedFolder } from './RequestedFolder';
import { useRef, useState } from 'react';
import { ChevronRight, ShieldIcon, TerminalIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PermissionOption } from '@qlan-ro/mainframe-types';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { GateCardShell, GateHead, GATE_BODY_INSET } from './shared/GateShell';
import { buildOptionResponse } from './build-control-response';
import { gateEyebrow, type GateContext, type ReplyFn } from './gate-types';
import { GrantList, OmittedList } from './GrantList';
import { grantLines, readSuggestions, type GrantLine } from './permission-grants';
import { OptionsFooter } from './PermissionOptions';
import { useShownToEnd, type AllowedPart } from './use-shown-to-end';
import { visibleText } from './visible-text';

export type { ReplyFn } from './gate-types';

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

/** Marks the block `useShownToEnd` measures; focusable so that the button that showed it can hand focus on. */
const allowedPart = (id: string) => ({ 'data-allowed-part': id, tabIndex: -1 });
const ALLOWED_PART = 'rounded-sm focus-visible:focus-line-inset';

/** Shells whose name needs no line of its own beside "Run a command". */
const SHELLS = new Set(['Bash', 'command_execution']);

/** The tool and its command are shown whole: the gate's slot scrolls them, and the count says how far they go. */
function ToolRequest({ toolName, command }: { toolName: string; command?: string }) {
  return (
    <>
      {!(command && SHELLS.has(toolName)) && (
        <div className="flex items-start gap-2">
          <TerminalIcon className="mt-[0.5px] size-3.5 shrink-0 text-muted-foreground" />
          <span
            className="stored-order min-w-0 font-mono text-control/[normal] font-semibold wrap-anywhere text-foreground"
            dir="ltr"
          >
            {toolName}
          </span>
        </div>
      )}
      {command && (
        <p
          data-testid="chat-permission-command"
          dir="ltr"
          className="stored-order font-mono text-command wrap-anywhere whitespace-pre-wrap text-foreground"
        >
          {visibleText(command)}
        </p>
      )}
    </>
  );
}

function CommandLines({ command }: { command: string }) {
  const lines = command.split('\n').length;
  if (lines === 1) return null;
  return (
    <>
      {' '}
      <span
        data-testid="chat-permission-command-lines"
        className="ml-1 text-meta font-normal text-muted-foreground tabular-nums"
      >
        {lines} lines
      </span>
    </>
  );
}

function DetailsToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      data-testid="chat-permission-details-toggle"
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="-mr-1 flex min-h-6 items-center gap-1 rounded-sm px-1 text-meta/[1.45] text-muted-foreground hover:text-foreground focus-visible:focus-line"
    >
      Details
      <ChevronRight className={cn('size-3 transition-transform', open && 'rotate-90')} />
    </button>
  );
}

/** The key that leads here from the message box; on the request, its answers show their own. */
function RequestKey() {
  const chord = useKeybindingsStore(() => chordHint('chat.focus-composer'));
  if (!chord || document.documentElement.dataset.transcriptDensity === 'touch') return null;
  return (
    <kbd
      aria-hidden
      data-testid="chat-gate-key"
      className="rounded-sm border border-input px-1 font-sans text-meta/[18px] text-muted-foreground group-focus-within/gate:hidden"
    >
      {chord}
    </kbd>
  );
}

/** Whole, like the command: no scroller of its own. */
function Details({ text }: { text: string }) {
  return (
    <div className={cn('pr-4 pb-2', GATE_BODY_INSET)}>
      {/* `bg-code-surface`, not the terminal palette: a JSON payload is no terminal output. */}
      <pre
        {...allowedPart('details')}
        data-testid="chat-permission-details-pre"
        dir="ltr"
        className="stored-order animate-in rounded-sm bg-code-surface p-3 font-mono text-meta/[1.5] wrap-anywhere whitespace-pre-wrap text-foreground duration-150 fade-in-0 focus-visible:focus-line-inset"
      >
        {text}
      </pre>
    </div>
  );
}

// ---------------------------------------------------------------------------
// PermissionGate
// ---------------------------------------------------------------------------

export interface PermissionGateProps {
  entry: ChatPermissionEntry;
  /** Called with the response for whichever adapter-supplied option the user picked. */
  reply: ReplyFn;
  context?: GateContext;
}

/** The command a shell-like request runs, shown without opening the details. */
function commandOf(input: Record<string, unknown>): string | undefined {
  return typeof input.command === 'string' && input.command.trim() ? input.command : undefined;
}

/**
 * The options as offered, minus an "always" whose every suggestion was dropped:
 * pressing it would save nothing. An adapter that suggests nothing (Codex) means
 * its own "always", and keeps it.
 */
function offeredOptions(options: PermissionOption[], saves: boolean, suggested: boolean): PermissionOption[] {
  return suggested && !saves ? options.filter((option) => option.kind !== 'allow_always') : options;
}

function allowedParts(
  name: string,
  command: string | undefined,
  edits: readonly RequestedEdit[] | null,
  folder: string | undefined,
  details: string | undefined,
  grants: readonly GrantLine[],
) {
  // What is allowed, as far as it is on show: Details once they are open, the rules only when they can be saved.
  const tool = command
    ? { name: 'the command', text: `${name}\n${visibleText(command)}` }
    : edits
      ? { name: 'the change', text: editsText(edits) }
      : { name: 'the request', text: name };
  const parts: AllowedPart[] = [{ id: 'tool', ...tool }];
  if (folder) parts.push({ id: 'folder', name: 'the folder', text: folderWarning(folder) });
  if (details !== undefined) parts.push({ id: 'details', name: 'the details', text: details });
  if (grants.length > 0) {
    parts.push({
      id: 'grants',
      name: 'what “Always allow” saves',
      text: grants.map(({ verb, subject, where }) => `${verb} ${subject} ${where}`).join('\n'),
    });
  }
  return parts;
}

export function PermissionGate({ entry, reply, context }: PermissionGateProps) {
  const { request } = entry;
  const { name, details } = requestSummary(request.toolName, request.input);
  const { updates, omitted } = readSuggestions(request.suggestions);
  const grants = grantLines(updates);
  const options = offeredOptions(entry.options, grants.length > 0, updates.length + omitted.length > 0);
  const offersAlways = options.some((option) => option.kind === 'allow_always');
  const command = commandOf(request.input);
  const requested = command ? null : requestedEdits(request.toolName, request.input);
  const edits = requested && visibleEdits(requested);
  const workingFolder = useWorkingFolder();
  const shorten = (path: string) => pathWithin(context?.elsewhere ? undefined : workingFolder, path);
  const folder = requestedFolder(request.toolName, request.input);
  const action = command ? 'Run a command' : edits && editsTitle(edits, shorten);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsText = visibleText(JSON.stringify(details, null, 2));

  const gateRef = useRef<HTMLDivElement>(null);
  const parts = allowedParts(
    name,
    command,
    edits,
    folder,
    detailsOpen ? detailsText : undefined,
    offersAlways ? grants : [],
  );
  const shown = useShownToEnd(gateRef, request.requestId, parts);

  // The clicked option's own id travels with the answer (spec decision 12 —
  // the daemon sees which offered option was actually selected, not a
  // client-synthesized stand-in), alongside the rich ControlResponse it maps to.
  const onSelect = (option: PermissionOption) => void reply(buildOptionResponse(entry, option), option.optionId);

  return (
    <div ref={gateRef} data-testid="chat-permission-gate">
      <GateCardShell accent="warning">
        <GateHead
          icon={<ShieldIcon className="size-3.5" />}
          tileClassName="bg-warning-surface text-warning"
          eyebrow={gateEyebrow(
            command && name === 'Bash' ? 'Permission required · Bash' : 'Permission required',
            context,
            { withTitle: action != null },
          )}
          title={action ?? context?.title ?? 'Permission Required'}
          titleSpelledOut={action != null}
          titleNote={command ? <CommandLines command={command} /> : edits && <EditStats edits={edits} />}
          right={
            <>
              {hasHiddenDetails(details, { command, edits }) && (
                <DetailsToggle open={detailsOpen} onToggle={() => setDetailsOpen((open) => !open)} />
              )}
              <RequestKey />
            </>
          }
          titleClassName={action == null && context?.title == null ? 'gate-default-permission-title' : undefined}
        />
        <div className={cn('pr-4 pb-2', GATE_BODY_INSET)}>
          <div {...allowedPart('tool')} className={ALLOWED_PART}>
            {edits ? (
              <RequestedEdits edits={edits} shorten={shorten} />
            ) : (
              <ToolRequest toolName={name} command={command} />
            )}
          </div>
        </div>
        {typeof request.input.description === 'string' && request.input.description.trim() && (
          <p
            data-testid="chat-permission-note"
            className={cn('pr-4 pb-2 text-meta/[1.45] text-muted-foreground', GATE_BODY_INSET)}
          >
            The agent’s note: <bdi>{visibleText(request.input.description)}</bdi>
          </p>
        )}
        {folder && <RequestedFolder folder={folder} />}
        {detailsOpen && <Details text={detailsText} />}
        {offersAlways && <GrantList grants={grants} />}
        <OmittedList omitted={omitted} offersAlways={offersAlways} />
        <OptionsFooter
          key={request.requestId}
          options={options}
          grants={grants}
          parts={parts}
          shown={shown}
          onSelect={onSelect}
        />
      </GateCardShell>
    </div>
  );
}
