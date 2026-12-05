export interface FakeController {
  hasRemoteId: () => boolean;
  getDaemonId: () => string;
  setRemoteId: (id: string) => void;
  setRemoteIdCalls: string[];
  remoteId: string | null;
  localId: string;
}
export const fakeControllers = new Map<string, FakeController>();
export function makeFakeController(localId: string, remoteId: string | null = null): FakeController {
  const ctrl: FakeController = {
    localId,
    remoteId,
    setRemoteIdCalls: [],
    hasRemoteId: () => ctrl.remoteId != null,
    getDaemonId: () => ctrl.remoteId ?? ctrl.localId,
    setRemoteId: (id: string) => {
      ctrl.setRemoteIdCalls.push(id);
      ctrl.remoteId = id;
    },
  };
  return ctrl;
}
