import { useCallback, useEffect, useMemo, useState } from 'react';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import {
  createCloudBotsApi,
  type SharedBot,
  type SharedBotSettings,
} from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { errorText } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { botDrafts } from '../projects/settings/bot-drafts';
import type { Scope } from './audience';

export interface SharedBotDraft {
  name: string;
  purpose?: string;
  instructions: string;
  /** Null for the worker's default. */
  model: string | null;
  audience: 'project' | 'selected';
  membershipIds: string[];
}

function draftOf(bot: SharedBotSettings): SharedBotDraft {
  const { name, instructions, model, audience } = bot;
  return {
    name,
    purpose: bot.purpose,
    instructions,
    model,
    audience,
    membershipIds: bot.audience === 'selected' ? bot.membershipIds : [],
  };
}

const same = (a: SharedBotDraft, b: SharedBotDraft) => {
  const text = (d: SharedBotDraft) =>
    JSON.stringify([d.name.trim(), d.purpose?.trim(), d.instructions, d.model, d.audience]);
  const chosen = (d: SharedBotDraft) => (d.audience === 'selected' ? [...d.membershipIds].sort().join() : '');
  return text(a) === text(b) && chosen(a) === chosen(b);
};
const refused = (error: unknown, code: string) => error instanceof CloudError && error.code === code;

const useSharedDraft = botDrafts<SharedBotSettings, SharedBotDraft>();

function useSettings({ account, project }: Scope, bot: SharedBot) {
  const api = useMemo(() => createCloudBotsApi(account.transport, project.id), [account, project.id]);
  const [base, setBase] = useState<SharedBotSettings>();
  const key = JSON.stringify([account.profile.id, project.membershipId, project.id, bot.workerId, bot.id]);
  const { edit, remember, clear, putAway } = useSharedDraft(key, bot.workerId);
  const draft = edit?.draft ?? (base && draftOf(base));
  const change = (next: SharedBotDraft, original = edit?.base ?? base) => {
    if (!original) return;
    if (same(draftOf(original), next)) clear();
    else remember(original, next);
  };
  const [error, setError] = useState('');
  const load = useCallback(() => {
    const show = (settings: SharedBotSettings) => {
      setBase(settings);
    };
    api.settings(bot.id).then(show, (failure: unknown) => {
      setError(errorText(failure, `Couldn’t load ${bot.name}. Try again.`));
    });
  }, [api, bot.id, bot.name]);
  useEffect(load, [load]);
  const retry = () => {
    setError('');
    load();
  };
  return { api, base: edit?.base ?? base, setBase, draft, setDraft: change, clear, putAway, error, setError, retry };
}

/** The owner's edit of a shared bot. An edit made on an older version is never saved over a newer one. */
export function useSharedBotEdit(scope: Scope, bot: SharedBot, saved: () => void) {
  const { api, base, setBase, draft, setDraft, clear, putAway, error, setError, retry } = useSettings(scope, bot);
  const [latest, setLatest] = useState<SharedBotSettings>();
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!base || !draft || busy) return;
    setBusy(true);
    setError('');
    try {
      const { audience, membershipIds, ...fields } = draft;
      const readers = audience === 'selected' ? { audience, membershipIds } : { audience };
      await api.edit(bot.id, { revision: base.revision, ...fields, ...readers });
      clear();
      return saved();
    } catch (failure) {
      if (refused(failure, 'stale_revision')) setLatest(await api.settings(bot.id).catch(() => undefined));
      if (refused(failure, 'bot_removed')) setError(`${bot.name} was removed, so it can’t be changed.`);
      else setError(errorText(failure, `Couldn’t save ${bot.name}. Try again.`));
    }
    setBusy(false);
  }

  function settle(next: SharedBotDraft | undefined) {
    setBase(latest);
    if (next) setDraft(next, latest);
    else clear();
    setLatest(undefined);
    setError('');
  }
  return {
    base,
    draft,
    setDraft,
    /** The version someone else saved during this edit. */
    latest,
    busy,
    error,
    dirty: !!base && !!draft && !same(draftOf(base), draft),
    retry,
    putAway,
    save,
    keep: () => settle(draft),
    discard: () => settle(latest && draftOf(latest)),
  };
}
