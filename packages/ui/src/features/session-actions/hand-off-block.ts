/** Why the open chat can't be handed off right now, in the order a person would fix it. Pure. */
export interface HandOffFacts {
  connected: boolean;
  /** Who or what it already went to. */
  handedTo?: string;
  /** The worker it is on its way to. */
  movingTo?: string;
  bot: boolean;
  temporary: boolean;
  projectless: boolean;
  automation: boolean;
  /** Who accepted the chat. An offer nobody accepted makes way for another hand-off. */
  takingOver?: string;
  waiting: boolean;
  running: boolean;
  /** Another worker or person exists, or isn't ruled out yet. */
  hasTarget: boolean;
  /** Whether this build can invite people to a project. */
  canInvite: boolean;
}

export function handOffBlock(facts: HandOffFacts): string | undefined {
  if (facts.bot) return 'Bot chats stay on their worker';
  if (facts.temporary) return 'Temporary sessions can’t be handed off';
  if (facts.automation) return 'Automation sessions can’t be handed off';
  if (facts.projectless) return 'Only sessions in a project can be handed off';
  if (facts.handedTo) return `Already handed off to ${facts.handedTo}`;
  if (facts.movingTo) return `Moving to ${facts.movingTo}`;
  if (!facts.connected) return 'Hand off when its worker is online';
  if (facts.takingOver) return `${facts.takingOver} is taking over`;
  if (facts.waiting) return 'Answer the agent, then hand off';
  if (facts.running) return 'Hand off when the agent is idle';
  if (!facts.hasTarget)
    return facts.canInvite
      ? 'Connect another worker or invite someone to the project first'
      : 'Connect another worker first';
  return undefined;
}
