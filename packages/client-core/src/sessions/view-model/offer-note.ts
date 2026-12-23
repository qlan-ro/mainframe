import type { HandoffReadiness } from '../../api/cloud-handoffs';

/**
 * What the owner of an offered chat reads above its composer. `state` is `pending` until the recipient accepts, then
 * what holds the chat up. `detail` says until when for `busy`, and what is wrong for any other trouble.
 * Without `to` the recipient can't be named.
 */
export function offerNote(to: string | undefined, state: 'pending' | HandoffReadiness, detail?: string): string {
  if (state === 'pending')
    return `Waiting for ${to ?? 'someone in the project'} to take over. What you do until then goes along.`;
  const accepted = `${to ?? 'Someone in the project'} accepted`;
  switch (state) {
    case 'waiting':
      return `${accepted}. The chat moves while both workers are online.`;
    case 'ready':
      return `${accepted}. The chat is ready and waits for ${to ?? 'them'} to finish taking it over. To go on here, take it back.`;
    case 'busy':
      return `${accepted}. The chat goes over ${detail ?? 'once the agent is done'}.`;
    case 'review':
      return `${accepted}, but something new in the chat needs your OK before it goes. ${detail ?? ''}`.trim();
    default:
      return `${accepted}, but the chat can’t go yet. ${detail ?? ''}`.trim();
  }
}
