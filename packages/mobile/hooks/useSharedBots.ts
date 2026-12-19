import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { useCloudAccount } from '../lib/cloud/account';
import { refreshSharedDirectory, useSharedDirectory, type SharedProject } from '../lib/shared-bots/directory';
import { botOrigin } from '../lib/shared-bots/endpoint';
import { accessLost, connectBot, type BotLink } from '../lib/shared-bots/gateway';
import type { BotSessionSummary } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

const POLL = 15_000;

function whileActive(tick: () => void) {
  tick();
  const timer = setInterval(() => {
    if (AppState.currentState === 'active') tick();
  }, POLL);
  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') tick();
  });
  return () => {
    clearInterval(timer);
    subscription.remove();
  };
}

export function useSharedDirectoryPolling() {
  const account = useCloudAccount((s) => s.account);
  useEffect(() => {
    if (!account) return;
    return whileActive(() => void refreshSharedDirectory());
  }, [account]);
  return useSharedDirectory();
}

function follow(link: BotLink, apply: (sessions: BotSessionSummary[]) => void) {
  let stopped = false;
  let reading = false;
  const stop = whileActive(() => {
    if (reading) return;
    reading = true;
    link.sessions().then(
      (sessions) => {
        reading = false;
        if (!stopped) apply(sessions);
      },
      (error: unknown) => {
        reading = false;
        if (!stopped && accessLost(error)) apply([]);
      },
    );
  });
  return () => {
    stopped = true;
    stop();
    link.close();
  };
}

export function useSharedSessions(entry: SharedProject, bot: SharedBot) {
  const account = useCloudAccount((s) => s.account);
  const [sessions, setSessions] = useState<BotSessionSummary[]>([]);
  const projectId = entry.project.id;
  const membershipId = entry.project.membershipId;
  useEffect(() => {
    if (!account) return;
    let link: BotLink;
    try {
      link = connectBot(createCloudBotsApi(account.transport, projectId), bot.id, botOrigin(bot.id));
    } catch {
      return;
    }
    const stop = follow(link, setSessions);
    return () => {
      stop();
      setSessions([]);
    };
  }, [account, projectId, membershipId, bot.id]);
  return sessions;
}
