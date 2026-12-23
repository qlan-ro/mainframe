import { useEffect } from 'react';
import { create } from 'zustand';
import {
  createCloudProjectSettingsApi,
  type CloudProjectSettings,
} from '@qlan-ro/mainframe-client-core/api/cloud-project-settings';
import type { ProjectAccess } from './project-knowledge';

interface State {
  readonly access: ProjectAccess;
  readonly value?: CloudProjectSettings;
  readonly failed: boolean;
}

/** By membership: what someone read as a member says nothing once they join again. */
const useSettingsStore = create<{ readonly byMember: ReadonlyMap<string, State> }>(() => ({ byMember: new Map() }));
const latest = new Map<string, symbol>();

/** Keeps what `request` answers, unless a later request for the same project began meanwhile. */
async function remember(access: ProjectAccess, request: Promise<CloudProjectSettings>): Promise<void> {
  const key = access.project.membershipId;
  const ticket = Symbol();
  latest.set(key, ticket);
  const put = (change: Pick<State, 'failed'> & Partial<State>) => {
    if (latest.get(key) !== ticket || access.account.signal.aborted) return;
    useSettingsStore.setState(({ byMember }) => ({
      byMember: new Map(byMember).set(key, { ...byMember.get(key), access, ...change }),
    }));
  };
  try {
    put({ value: await request, failed: false });
  } catch (error) {
    put({ failed: true });
    throw error;
  }
}

const apiOf = ({ account, project }: ProjectAccess) => createCloudProjectSettingsApi(account.transport, project.id);
const load = (access: ProjectAccess) => remember(access, apiOf(access).read()).catch(() => undefined);

/** Owner only. When it is refused, the settings are read again and the refusal is thrown. */
export async function saveCloudProjectSettings(access: ProjectAccess, next: CloudProjectSettings): Promise<void> {
  const request = apiOf(access).save(next);
  try {
    await remember(access, request);
  } catch (error) {
    await load(access);
    throw error;
  }
}

/** The project's settings for everyone in it, read again whenever the shared workspace is. */
export function useCloudProjectSettings(access: ProjectAccess | null) {
  const account = access?.account;
  const project = access?.project;
  const state = useSettingsStore((s) => (project ? s.byMember.get(project.membershipId) : undefined));
  useEffect(() => {
    if (account && project) void load({ account, project });
  }, [account, project]);
  return state?.access.account === account ? state : undefined;
}
