import { clampEffort, providers } from './catalog.mjs';

export const provider = (s, id) => providers(s.proxy).find((item) => item.id === id);
export const byId = (s, id) =>
  providers(s.proxy)
    .flatMap((item) => item.models)
    .find((model) => model.id === id);
export const current = (s) => byId(s, s.model);

/** What picking `model` from its row gives: the chat's effort, clamped; else the provider's own. */
export function carried(s, model) {
  const own = s.effort ?? provider(s, model.src).fallback;
  return { level: clampEffort(own, model.efforts), inherited: s.effort == null };
}
