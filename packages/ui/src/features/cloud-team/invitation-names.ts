import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

type Names = Record<string, string>;
export const useInvitationNames = create<{ names: Names }>()(
  persist(() => ({ names: {} }), { name: 'mf-invitation-names', storage: guardedStorage() }),
);

const keyOf = (member: string, id: string) => JSON.stringify([member, id]);

export const useInvitationName = (member: string, id: string) =>
  useInvitationNames((s) => s.names[keyOf(member, id)] ?? '');

export function invitationName(member: string, id: string) {
  return useInvitationNames.getState().names[keyOf(member, id)] ?? '';
}

export function nameInvitation(member: string, id: string, name: string) {
  const key = keyOf(member, id);
  const names = { ...useInvitationNames.getState().names };
  if (name) names[key] = name;
  else delete names[key];
  useInvitationNames.setState({ names });
}
