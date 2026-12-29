import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

/** Workers whose first visit to Automations is over. */
export const useIntroducedWorkers = create<Record<string, true>>()(
  persist(() => ({}), { name: 'mf:automations-introduced', storage: guardedStorage() }),
);
