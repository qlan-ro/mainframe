import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

type Names = Record<string, string>;
export const useInvitationNames = create<{ names: Names }>()(
  persist(() => ({ names: {} }), { name: 'mf-invitation-names', storage: guardedStorage() }),
);

export function invitationName(member: string, id: string) {
  return useInvitationNames.getState().names[JSON.stringify([member, id])] ?? '';
}

export function nameInvitation(member: string, id: string, name: string) {
  const key = JSON.stringify([member, id]);
  const names = { ...useInvitationNames.getState().names };
  if (name) names[key] = name;
  else delete names[key];
  useInvitationNames.setState({ names });
}
