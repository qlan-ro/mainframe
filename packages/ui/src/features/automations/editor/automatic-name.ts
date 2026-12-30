/** The name a new automation gets from what it does: the agent's request, or else its first step. */
import type { ActionCatalogEntry, AutomationStep, ChipText } from '../contract';
import { VERB_META } from './verb-meta';

const LONGEST = 50;

/** The first sentence, cut between words like the title of a session. */
function headline(text: string): string {
  const words = text.replace(/\s+/g, ' ').trim();
  const sentence = (/^.*?[^.!?][.!?](?=\s|$)/.exec(words)?.[0] ?? words).replace(/\.$/, '');
  if (sentence.length <= LONGEST) return sentence;
  const cut = sentence.slice(0, LONGEST);
  const space = cut.lastIndexOf(' ');
  return `${space > 20 ? cut.slice(0, space) : cut}…`;
}

const plain = (text: ChipText): string => text.filter((part) => typeof part === 'string').join('');

function said(step: AutomationStep, catalog: ActionCatalogEntry[]): string {
  switch (step.kind) {
    case 'ask_agent':
      return plain(step.prompt);
    case 'ask_me':
      return step.title;
    case 'notify':
      return plain(step.message);
    case 'run_action':
      return catalog.find((action) => action.id === step.actionId)?.title ?? '';
    default:
      return '';
  }
}

export function automaticName(steps: AutomationStep[], catalog: ActionCatalogEntry[]): string {
  const request = steps.find((step) => step.kind === 'ask_agent' && plain(step.prompt).trim() !== '');
  const step = request ?? steps[0];
  if (!step) return 'New automation';
  return headline(said(step, catalog)) || VERB_META[step.kind].label;
}
