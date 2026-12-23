/** Offers whose files can't leave yet, because the worker that has them doesn't know the recipient's device. */
import { create } from 'zustand';

/** The chat to open, where its owner checks the device. */
export interface RefusedDevice {
  chatId: string;
  workerId: string;
}

export const useRefusedDevices = create<{ byOffer: Readonly<Record<string, RefusedDevice>> }>(() => ({ byOffer: {} }));

export const refusedDevices = {
  add: (offerId: string, chat: RefusedDevice) =>
    useRefusedDevices.setState(({ byOffer }) => ({ byOffer: { ...byOffer, [offerId]: chat } })),
  drop: (offerId: string) =>
    useRefusedDevices.setState((state) => {
      if (!(offerId in state.byOffer)) return state;
      const byOffer = { ...state.byOffer };
      delete byOffer[offerId];
      return { byOffer };
    }),
  clear: () => useRefusedDevices.setState({ byOffer: {} }),
};
