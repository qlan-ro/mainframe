/** Tasks that failed while the person was writing. They are told once, with the requests that waited meanwhile. */
import { create } from 'zustand';

export interface HeldFailure {
  chatId: string;
  session: string;
}

export const useHeldFailures = create<{ failed: readonly HeldFailure[] }>(() => ({ failed: [] }));

export const holdFailure = (failure: HeldFailure) =>
  useHeldFailures.setState(({ failed }) => ({
    failed: [...failed.filter(({ chatId }) => chatId !== failure.chatId), failure],
  }));

export const forgetFailure = (chatId: string) =>
  useHeldFailures.setState(({ failed }) => ({ failed: failed.filter((failure) => failure.chatId !== chatId) }));

export const forgetFailures = () => useHeldFailures.setState({ failed: [] });
