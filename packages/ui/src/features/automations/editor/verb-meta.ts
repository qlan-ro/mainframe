/**
 * Verb/block metadata for the editor's Add-step menu and card chrome (ts153
 * wf2-base.jsx `WF2_VERB`, ported onto the exact contract step kinds). The
 * four verbs that PRODUCE tokens (`ask_agent`/`ask_me`/`run_action`/
 * `set_variable`) reuse `sourceKindStyle` from `fields/TokenChip.tsx` so a step's card chrome and
 * its own chips never drift in color; `notify`/`if`/`repeat` get their own
 * entries. `if` reuses `--mf-accent-violet` (an exact hue match for the
 * prototype's If color); `repeat` deliberately reuses `item`'s green — the
 * block bracket and its ⟨Current item⟩ chip are the same hue in ts153 too.
 * `notify` has no pre-seeded `--mf-auto-*` token (only violet/kind-question/
 * kind-loop/kind-parallel/kind-call exist, none teal) — reusing
 * `--mf-accent-amber` here rather than hardcoding a new hex; flagged for
 * design review.
 */
import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  Bot,
  CircleStop,
  GitBranch,
  GitFork,
  MessageSquare,
  Plug,
  RefreshCw,
  Repeat,
  RotateCw,
  Timer,
  Variable,
} from 'lucide-react';
import type { AutomationStep } from '../contract';
import { sourceKindStyle } from '../fields/TokenChip';

type VerbKind = AutomationStep['kind'];

export interface VerbMeta {
  icon: LucideIcon;
  iconClass: string;
  tintClass: string;
  /**
   * Block cards only (`if`/`repeat`): the card body's faint wash. ts153
   * (wf2-editor.jsx `WfStepCard`'s block branch) uses a much fainter
   * `wf2Rgba(v.color, 0.045)` for the body than the `0.13` icon swatch —
   * `tintClass` alone (~0.12) is too strong for the body, so blocks get
   * their own weaker token here.
   */
  cardTintClass?: string;
  label: string;
  /** Its name in the Add step list, where that differs. */
  menuLabel?: string;
  /** What the list says beside the name. */
  hint?: string;
  block?: boolean;
}

const agentStyle = sourceKindStyle('agent');
const askmeStyle = sourceKindStyle('askme');
const actionStyle = sourceKindStyle('action');
const itemStyle = sourceKindStyle('item');
const variableStyle = sourceKindStyle('variable');

export const VERB_META: Record<VerbKind, VerbMeta> = {
  ask_agent: {
    icon: Bot,
    iconClass: agentStyle.iconClass,
    tintClass: agentStyle.tintClass,
    label: 'Ask agent',
    hint: 'give it a task',
  },
  ask_me: {
    // Same glyph as RunStepRow's "Open agent chat" button — one lucide family for the artboard's single "chat" SF symbol.
    icon: MessageSquare,
    iconClass: askmeStyle.iconClass,
    tintClass: askmeStyle.tintClass,
    label: 'Ask me',
    hint: 'wait for my answer',
  },
  run_action: {
    icon: Plug,
    iconClass: actionStyle.iconClass,
    tintClass: actionStyle.tintClass,
    label: 'Run an action',
  },
  set_variable: {
    icon: Variable,
    iconClass: variableStyle.iconClass,
    tintClass: variableStyle.tintClass,
    label: 'Set value',
    hint: 'reuse it as $name',
  },
  notify: {
    icon: Bell,
    iconClass: 'text-mf-accent-amber',
    tintClass: 'bg-mf-accent-amber/12',
    label: 'Notify me',
    hint: 'on Mac and phone',
  },
  wait: {
    // Shares notify's amber: both are passive punctuation between real work,
    // and neither produces a token, so neither earns a source-kind hue.
    icon: Timer,
    iconClass: 'text-mf-accent-amber',
    tintClass: 'bg-mf-accent-amber/12',
    label: 'Wait',
    hint: 'for a set time',
  },
  if: {
    icon: GitBranch,
    iconClass: 'text-mf-accent-violet',
    tintClass: 'bg-mf-accent-violet/12',
    cardTintClass: 'bg-mf-accent-violet/5',
    label: 'If … otherwise',
    hint: 'depending on a result',
    block: true,
  },
  loop: {
    // Same green as `repeat` — both are "run these steps more than once", and
    // splitting the hue would imply a difference in kind rather than in what
    // decides the next pass.
    icon: Repeat,
    iconClass: itemStyle.iconClass,
    tintClass: itemStyle.tintClass,
    cardTintClass: 'bg-mf-auto-kind-loop/5',
    label: 'Repeat while / until',
    block: true,
  },
  retry: {
    // Amber like the other "something went wrong" affordances — a retry is a
    // failure-handling block, not a control-flow one.
    icon: RefreshCw,
    iconClass: 'text-mf-accent-amber',
    tintClass: 'bg-mf-accent-amber/12',
    cardTintClass: 'bg-mf-accent-amber/5',
    label: 'Retry on failure',
    menuLabel: 'Retry',
    hint: 'if a step fails',
    block: true,
  },
  break: {
    icon: CircleStop,
    iconClass: 'text-mf-accent-amber',
    tintClass: 'bg-mf-accent-amber/12',
    label: 'Stop the loop',
    hint: 'leave it early',
  },
  repeat: {
    icon: RotateCw,
    iconClass: itemStyle.iconClass,
    tintClass: itemStyle.tintClass,
    cardTintClass: 'bg-mf-auto-kind-loop/5',
    label: 'Repeat for each',
    menuLabel: 'Repeat',
    hint: 'for each item, or until',
    block: true,
  },
  parallel: {
    // The pre-seeded `--mf-auto-kind-parallel` token this file's header
    // comment already reserved for this block.
    icon: GitFork,
    iconClass: 'text-mf-auto-kind-parallel',
    tintClass: 'bg-mf-auto-kind-parallel/12',
    cardTintClass: 'bg-mf-auto-kind-parallel/5',
    label: 'Run in parallel',
    hint: 'at the same time',
    block: true,
  },
};

type PickableKind = Exclude<VerbKind, 'run_action'>;

/** The rows of the Add step list. Actions stand between the two, and `break` joins them inside a loop. */
export const STEP_KINDS: PickableKind[] = ['ask_agent', 'ask_me', 'notify', 'wait', 'set_variable'];
export const STRUCTURE_KINDS: PickableKind[] = ['if', 'repeat', 'retry', 'parallel'];
