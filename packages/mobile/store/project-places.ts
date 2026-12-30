import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

type Place = 'pinned' | 'hidden';

/** Which projects stand first or out of the way on this phone, by the key of their group. */
interface ProjectPlaces {
  pinned: string[];
  hidden: string[];
  /** A project has one place, or none when it is in it already. */
  toggle: (key: string, place: Place) => void;
}

export const useProjectPlaces = create<ProjectPlaces>()(
  persist(
    (set) => ({
      pinned: [],
      hidden: [],
      toggle: (key, place) =>
        set((places) => {
          const [pinned, hidden] = [places.pinned, places.hidden].map((keys) => keys.filter((other) => other !== key));
          const next = { pinned: pinned!, hidden: hidden! };
          return places[place].includes(key) ? next : { ...next, [place]: [...next[place], key] };
        }),
    }),
    {
      name: 'mainframe-project-places',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ pinned, hidden }) => ({ pinned, hidden }),
    },
  ),
);
