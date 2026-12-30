/** What a notice says of a waiting request, and what can be answered there. */
import { openSessionById } from '@/lib/session-nav';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { answerKey } from '../chat/gates/answers';
import { buildAskUserQuestionResponse, buildOptionResponse } from '../chat/gates/build-control-response';
import type { ReplyFn } from '../chat/gates/gate-types';
import { grantLines, readSuggestions } from '../chat/gates/permission-grants';
import { SHELLS } from '../chat/gates/request-summary';
import { visibleLine, visibleName, visibleText } from '../chat/gates/visible-text';
import { gateKind, gateKinds, simpleQuestion, type RequestKind } from './request-model';

export interface Action {
  id: string;
  label: string;
  run: () => void | Promise<void>;
  /** The answer to lead with, told by what it does and never by its place. */
  main?: boolean;
  disabled?: boolean;
}

export interface RequestToast {
  key: string;
  kind: 'gate' | 'worktree';
  asks: RequestKind;
  chatId: string;
  time: number;
  session: string;
  title: string;
  description: string;
  storedOrder?: boolean;
  actions: Action[];
  /** A command and what the agent says about it, each on a line of its own. */
  command?: { text: string; note?: string; saves?: string };
}

const optionLabels: Record<string, string> = {
  allow_once: 'Allow once',
  allow_always: 'Always allow',
  reject_once: 'Reject',
};

interface GateBody extends Pick<RequestToast, 'description' | 'storedOrder' | 'actions' | 'command'> {
  /** The toast cannot show all that is asked. */
  hidden: boolean;
}

const PATHS = ['cwd', 'file_path', 'path'];
const PLACES = [...PATHS, 'url'];

const NOTE = 'description';
/** Longer than this it is no longer read in a notice. */
const LONGEST = 190;

interface Shown {
  /** Not all of the request fits. */
  hidden: boolean;
  saves: string;
}

const textOf = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** A shell command as the notice shows it: whole, or its first line and how much more there is. */
function commandLines(input: Record<string, unknown>, { hidden, saves }: Shown): RequestToast['command'] {
  const command = textOf(input.command);
  if (!command) return undefined;
  if (!hidden) {
    const note = textOf(input[NOTE]);
    return { text: visibleText(command), note: note && `The agent’s note: ${visibleText(note)}`, saves };
  }
  const lines = command.split('\n');
  const first = visibleText(lines[0]!).slice(0, 60).trimEnd();
  const long = lines.length > 1 ? `has ${lines.length} lines` : 'does not fit here';
  const whole = lines.length === 1 && command.length <= 60;
  return {
    text: whole ? visibleText(command) : `${first} …`,
    note: whole
      ? 'Open the session for the rest of the request.'
      : `This command ${long}. Open the session to read it all.`,
  };
}

function toolActions(entry: ChatPermissionEntry, reply: ReplyFn): GateBody {
  const { input, suggestions } = entry.request;
  const note = input[NOTE];
  // Another tool's name, or where it acts, is part of the request: those keep the line that names it all.
  const isCommand = SHELLS.has(entry.request.toolName) && PLACES.every((key) => input[key] === undefined);
  const noted = isCommand && textOf(input.command) !== '' && typeof note === 'string' && note.length <= LONGEST;
  const args = Object.entries(input).filter(([key]) => !(noted && key === NOTE));
  const target = args
    .map(([key, value]) => {
      const spellOut = PATHS.includes(key) ? visibleName : visibleText;
      const shown = typeof value === 'string' ? spellOut(value) : '';
      return args.length > 1 ? `${key}: ${shown}` : shown;
    })
    .join(' · ');
  const name = visibleName(entry.request.toolName);
  const canShowTarget =
    !entry.synthesizedRequest &&
    args.length > 0 &&
    args.length <= 2 &&
    args.every(
      ([key, value]) =>
        ['command', ...PLACES].includes(key) &&
        typeof value === 'string' &&
        value.trim() !== '' &&
        !/[\r\n\t]/.test(value),
    ) &&
    target.length <= LONGEST;
  const { updates, omitted } = readSuggestions(suggestions);
  const lines = grantLines(updates);
  const [only] = lines;
  // “Always allow saves Bash(…)” has said Allow already.
  const grants =
    lines.length === 1 && only?.verb === 'Allow'
      ? [`${only.subject} ${only.where}`]
      : lines.map(({ verb, subject, where }) => `${verb} ${subject} ${where}`);
  const grantText = grants.join(', ');
  const canShowGrants = omitted.length === 0 && grantText.length <= 130;
  const actions = entry.options.flatMap((option) => {
    const label = option.kind === 'allow_always' && !grantText ? option.name : optionLabels[option.kind];
    if (!label || (!canShowTarget && option.kind !== 'reject_once')) return [];
    if (option.kind === 'allow_always' && !canShowGrants) return [];
    return [
      {
        id: option.optionId,
        label,
        main: option.kind === 'allow_once',
        run: () => reply(buildOptionResponse(entry, option), option.optionId),
      },
    ];
  });
  const description = [name, canShowTarget ? target : 'Open the session for details.'];
  const saves = canShowTarget && canShowGrants && grantText ? `Always allow saves ${grantText}.` : '';
  if (saves) description.push(saves);
  return {
    description: description.join(' · '),
    command: isCommand ? commandLines(input, { hidden: !canShowTarget, saves }) : undefined,
    storedOrder: canShowTarget,
    hidden: !canShowTarget,
    actions,
  };
}

export function describeGate(entry: ChatPermissionEntry, reply: ReplyFn, chatId: string) {
  const kind = gateKind(entry);
  const question = kind === 'question' ? simpleQuestion(entry.request.input.questions) : undefined;
  const { hidden, ...body }: GateBody =
    kind === 'tool'
      ? toolActions(entry, reply)
      : {
          hidden: !question,
          description:
            question?.question ?? (kind === 'plan' ? 'Review the plan in its session.' : 'Answer in the session.'),
          actions:
            question?.options.map(({ label }) => ({
              id: label,
              label: visibleLine(label),
              run: () =>
                reply(
                  buildAskUserQuestionResponse(
                    entry,
                    { [answerKey(question)]: label },
                    { [answerKey(question)]: { options: [label] } },
                  ),
                ),
            })) ?? [],
        };
  const open: Action = {
    id: 'open-session',
    label: 'Open session',
    main: hidden,
    run: () => {
      openSessionById(chatId);
    },
  };
  return {
    ...body,
    asks: kind,
    title: gateKinds[kind],
    actions: hidden ? [open, ...body.actions] : [...body.actions, open],
  };
}
