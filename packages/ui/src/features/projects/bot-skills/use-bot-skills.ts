import { useEffect, useEffectEvent, useState } from 'react';
import type { BotSkill } from '@qlan-ro/mainframe-types';

export type SkillsLoader = () => Promise<BotSkill[]>;

export interface AvailableSkills {
  skills?: BotSkill[];
  loading: boolean;
  error?: string;
  /** Loads the list once something needs it. */
  request: () => void;
  reload: () => void;
}

interface Loaded {
  token: string;
  skills?: BotSkill[];
  error?: string;
}

/** The skills `load` reads for `key` (worker, project and provider), fetched once `needed` or requested. */
export function useAvailableSkills(key: string, load: SkillsLoader, needed: boolean): AvailableSkills {
  const [requested, setRequested] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ token: '' });
  const active = needed || requested;
  const token = `${key}#${attempt}`;
  const read = useEffectEvent(load);
  useEffect(() => {
    if (!active) return;
    let live = true;
    read().then(
      (skills) => live && setLoaded({ token, skills }),
      (e: unknown) =>
        live && setLoaded({ token, error: e instanceof Error && e.message ? e.message : 'Couldn’t load skills.' }),
    );
    return () => {
      live = false;
    };
  }, [active, token]);
  const current = loaded.token === token ? loaded : undefined;
  return {
    skills: current?.skills,
    error: current?.error,
    loading: active && !current,
    request: () => setRequested(true),
    reload: () => {
      setRequested(true);
      setAttempt((n) => n + 1);
    },
  };
}

/** Selected names the provider does not list; none until the list has loaded. */
export function missingSkills(selected: string[], available?: BotSkill[]): string[] {
  if (!available) return [];
  return selected.filter((name) => !available.some((skill) => skill.name === name));
}

/** Whether a bot with `selected` skills can be created now. */
export function skillsReady(selected: string[], available: AvailableSkills): boolean {
  return !selected.length || (!!available.skills && !missingSkills(selected, available.skills).length);
}
