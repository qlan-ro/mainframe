const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function sharedBotHostLabel(botId: string) {
  const hex = Array.from(new TextEncoder().encode(botId), (b) => b.toString(16).padStart(2, '0')).join('');
  const label = 'bot-' + hex;
  if (!botId || label.length > 63) throw new Error('This shared bot has an invalid ID.');
  return label;
}

export function sharedBotOrigin(botId: string, domain: unknown) {
  const label = sharedBotHostLabel(botId);
  if (typeof domain !== 'string' || !DOMAIN.test(domain)) throw new Error('Shared bots are unavailable in this build.');
  return `https://${label}.${domain}`;
}
