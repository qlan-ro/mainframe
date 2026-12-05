/** What a sub-agent's Result block says (`AgentSteps`): the agent's own last words or what was delivered. */
import type { AgentOutcome } from './agent-outcome';

export const normal = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Whether the agent's own last words say all that was delivered: it is their end, block for block. */
function saysAll(own: readonly string[], delivered: string): boolean {
  return own.some((_, start) => normal(own.slice(start).join('\n\n')) === delivered);
}

interface ResultView {
  readonly text: string;
  /** The text is the transcript's own, so it leaves the steps. */
  readonly own: boolean;
  /** The text is what was delivered. */
  readonly delivered: boolean;
  readonly label: string;
}

/**
 * What the Result block says. What was delivered is never hidden: the agent's
 * own words replace it only when they say all of it, and leave the steps only
 * when the block repeats them from its start.
 */
export function resultView(outcome: AgentOutcome, answer: readonly string[], result: string): ResultView {
  const label = outcome === 'failed' ? 'Error' : 'Result';
  const text = answer.join('\n\n');
  const [own, delivered] = [normal(text), normal(result)];
  if (outcome === 'done' && own) {
    if (!delivered || saysAll(answer, delivered)) return { text, own: true, delivered: false, label };
    return { text: result, own: delivered.startsWith(`${own} `), delivered: true, label };
  }
  // Going again after it once finished: what it brought back then stays readable.
  if (outcome === 'going')
    return {
      text: saysAll(answer, delivered) ? '' : result,
      own: false,
      delivered: true,
      label: 'Earlier result',
    };
  return { text: result, own: false, delivered: true, label };
}

/** The steps of a tab that shows the call's own text itself (W8): only words that text repeats whole leave them. */
export function bareView(answer: readonly string[], result: string): ResultView {
  const own = normal(answer.join('\n\n'));
  return { text: '', own: own !== '' && own === normal(result), delivered: true, label: '' };
}
