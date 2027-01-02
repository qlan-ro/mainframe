import { useEffect } from 'react';
import type { CredentialRequest } from '@qlan-ro/mainframe-types';
import { useActiveWorkerId } from '@/features/projects/placement/worker-client';
import { openSettings } from '@/features/settings/open-settings';
import { isWorkspace } from '@/lib/daemon/workspace';
import { getHost } from '@/lib/host';
import { openSessionById } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';
import { useSettingsStore } from '@/store/settings';
import { useUiPrefs } from '@/store/ui-prefs';
import { putOff, requestEnded, syncRequests, useApprovedOn, useCredentialRequests } from './requests';
import { RequestOrigin, RequestTitle } from './RequestTitle';
import { reviewRequest } from './review-request';

const POLL_MS = 5000;
/** More than this many at once become one toast that leads to Settings. */
const MOST_TOASTS = 3;

/** Chat events name the waiting chat but not its request, so this asks while the window is visible. */
function useRequestPolling(workerId: string) {
  useEffect(() => {
    const approval = getHost().credentialApproval;
    if (!approval || isWorkspace(workerId)) return;
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      // An offline or older worker shows elsewhere; the next look tries again.
      syncRequests().catch(() => undefined);
    };
    look();
    const timer = setInterval(look, POLL_MS);
    document.addEventListener('visibilitychange', look);
    const listening = approval.onEnded(requestEnded);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
      void listening.then((stop) => stop());
    };
  }, [workerId]);
}

interface BodyProps {
  request?: CredentialRequest;
  onReview: () => void;
  onLater: () => void;
}

function ToastBody({ request, onReview, onLater }: BodyProps) {
  const approveOn = useApprovedOn();
  const many = approveOn ? `Approve them on ${approveOn}.` : 'They need your approval before anything changes.';
  return (
    <div className="flex flex-col gap-1.5">
      <p className="wrap-anywhere">{request ? <RequestOrigin request={request} /> : many}</p>
      <div data-request-actions="" className="flex flex-wrap justify-end gap-1.5">
        {!(request && approveOn) && (
          <button type="button" data-button="" data-testid="credential-toast-review" onClick={onReview}>
            Review
          </button>
        )}
        <button type="button" data-button="" data-cancel="" data-testid="credential-toast-later" onClick={onLater}>
          Later
        </button>
        {request?.grant?.chatId && (
          <button
            type="button"
            data-button=""
            data-cancel=""
            data-testid="credential-toast-open"
            onClick={() => {
              if (request.grant?.chatId) openSessionById(request.grant.chatId);
            }}
          >
            Open session
          </button>
        )}
      </div>
    </div>
  );
}

function raise(id: string, requests: CredentialRequest[]) {
  const [first] = requests;
  if (!first) return;
  const later = () => requests.forEach((request) => putOff(request.id));
  if (requests.length === 1) {
    mfToast.request({
      id,
      tone: 'warning',
      title: <RequestTitle request={first} />,
      body: <ToastBody request={first} onReview={() => void reviewRequest(first.id)} onLater={later} />,
    });
    return;
  }
  const toSettings = () => {
    openSettings('credentials');
    later();
  };
  mfToast.request({
    id,
    tone: 'warning',
    title: `${requests.length} credential requests are waiting`,
    body: <ToastBody onReview={toSettings} onLater={later} />,
  });
}

let raised = 0;

/** One toast per request nobody here has seen yet. It stays until the request is opened, put off or over. */
function RequestNotice({ requests }: { requests: CredentialRequest[] }) {
  const key = requests.map((request) => request.id).join(' ');
  useEffect(() => {
    // Sonner merges a toast into one that is still leaving under the same id, so each gets a fresh id.
    const id = `credential-request-${++raised}`;
    raise(id, requests);
    return () => mfToast.dismiss(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a request never changes under its id
  }, [key]);
  return null;
}

/** Notices requests from agents and paired devices on the active worker, except on the page that lists them. */
export function CredentialRequestToasts() {
  const workerId = useActiveWorkerId();
  useRequestPolling(workerId);
  const { workerId: owner, items } = useCredentialRequests();
  const inSettings = useUiPrefs((s) => s.sidebarView === 'settings');
  const onPage = useSettingsStore((s) => s.activeTab === 'credentials') && inSettings;
  if (owner !== workerId || onPage || !getHost().credentialApproval) return null;
  const unseen = items.filter((item) => item.state === 'waiting' && !item.known).map((item) => item.request);
  if (unseen.length > MOST_TOASTS) return <RequestNotice requests={unseen} />;
  return unseen.map((request) => <RequestNotice key={request.id} requests={[request]} />);
}
