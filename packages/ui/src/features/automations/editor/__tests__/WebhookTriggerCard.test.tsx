// The old card invented a public URL and claimed "Signature verified", so resting states are compared by their whole text.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mfToast } from '@/lib/toast';
import type { AutomationSummary, WebhookRegistration, WebhookTrigger } from '../../contract';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { EMPTY_LIBRARY } from '../../data/library-cache';
import { useAutomationsStore } from '../../data/use-automations-store';
import { WebhookTriggerCard } from '../WebhookTriggerCard';

vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), success: vi.fn() } }));

const TRIGGER: WebhookTrigger = { id: 't1', kind: 'webhook', hookId: 'hook-1' };
const REGISTRATION: WebhookRegistration = {
  hookId: 'hook-1',
  url: 'http://127.0.0.1:31415/api/automation-webhooks/hook-1',
  lastDeliveryAt: null,
};
const REGISTERED: WebhookTrigger = { ...TRIGGER, registration: REGISTRATION };
/** Only the register response carries the secret; the read type has no field for it. */
const WITH_SECRET = { ...REGISTRATION, secret: 'whsec_test' } as WebhookRegistration;

const SAVE_FIRST = 'Save the automation first — the daemon registers hooks from the saved definition.';
const LOCAL_ONLY = 'Local daemon URL — reachable only from this machine.';
const SECRET_NOTE =
  'Signing secret — sign every delivery with it. Shown once here; reveal it again any time, it never changes.';

/** Puts the automation in the store with `triggers` as its last-saved definition. */
function save(triggers: WebhookTrigger[]) {
  const automation = {
    id: 'auto-1',
    name: 'Mine',
    definition: { triggers, steps: [] },
  } as unknown as AutomationSummary;
  useAutomationsStore.setState({ libraries: { all: { ...EMPTY_LIBRARY, definitions: [automation] } } });
}

/** Feeds the patched trigger back in, as the editor does. */
function setup(
  initial: WebhookTrigger,
  registerWebhook = vi.fn(async () => WITH_SECRET),
  owner: { automationId?: string } = { automationId: 'auto-1' },
) {
  useAutomationsStore.setState({ gateway: createFakeGateway({ registerWebhook }) });
  const onChange = vi.fn();
  function Host() {
    const [trigger, setTrigger] = useState(initial);
    return (
      <WebhookTriggerCard
        trigger={trigger}
        onChange={(next) => {
          onChange(next);
          setTrigger(next);
        }}
        {...owner}
        testId="trig"
      />
    );
  }
  render(<Host />);
  return { onChange, registerWebhook };
}

const part = (name: string) => screen.queryByTestId(`trig-webhook-${name}`);
const cardText = () => screen.getByTestId('trig-webhook').textContent;

beforeEach(() => save([TRIGGER]));
afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

it.each([
  ['an automation never saved', {}],
  ['a trigger added since the last save', { automationId: 'auto-1' }],
])('cannot register %s, and says why', (_name, owner) => {
  save([]);
  setup(TRIGGER, undefined, owner);
  expect(cardText()).toBe(`${SAVE_FIRST}Register`);
  expect(part('register')).toBeDisabled();
});

it('registers a saved hook once, then shows its URL and secret but keeps the secret out of the saved trigger', async () => {
  let respond = (_registration: WebhookRegistration) => {};
  const registerWebhook = vi.fn(() => new Promise<WebhookRegistration>((resolve) => (respond = resolve)));
  const { onChange } = setup(TRIGGER, registerWebhook);
  expect(cardText()).toBe('The daemon hasn’t registered this hook yet — there is no URL to call.Register');

  await userEvent.click(part('register')!);
  expect(part('register')).toBeDisabled();
  expect(registerWebhook).toHaveBeenCalledExactlyOnceWith('auto-1', 't1');

  respond(WITH_SECRET);
  await waitFor(() => expect(part('url')).toBeInTheDocument());
  expect(cardText()).toBe(`${REGISTRATION.url}${LOCAL_ONLY}whsec_test${SECRET_NOTE}Reveal againNo deliveries yet`);
  expect(onChange.mock.calls).toEqual([[REGISTERED]]);
});

it('a stored registration shows no secret until a register call returns one, every time it is asked', async () => {
  const registerWebhook = vi.fn(async () => WITH_SECRET).mockResolvedValueOnce(REGISTRATION);
  setup(REGISTERED, registerWebhook);
  const withoutSecret = `${REGISTRATION.url}${LOCAL_ONLY}Reveal signing secretNo deliveries yet`;
  expect(cardText()).toBe(withoutSecret);

  await userEvent.click(part('reveal-secret')!);
  await waitFor(() => expect(part('reveal-secret')).toBeEnabled());
  expect(cardText()).toBe(withoutSecret);
  expect(mfToast.error).not.toHaveBeenCalled();

  for (const calls of [2, 3]) {
    await userEvent.click(part('reveal-secret')!);
    await waitFor(() => expect(part('secret')).toHaveTextContent('whsec_test'));
    expect(registerWebhook).toHaveBeenCalledTimes(calls);
    expect(registerWebhook).toHaveBeenLastCalledWith('auto-1', 't1');
  }
});

it('cannot reveal the secret of a trigger changed since the last save, and says why', async () => {
  save([]);
  setup(REGISTERED);
  expect(part('reveal-secret')).toBeDisabled();
  // The hint wraps the button — a disabled button never emits the hover itself.
  await userEvent.hover(part('reveal-secret')!.parentElement!);
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Save the automation first');
});

it.each([
  ['register', TRIGGER],
  ['reveal-secret', REGISTERED],
])('a failed %s call raises a toast and changes nothing', async (button, trigger) => {
  const { onChange } = setup(
    trigger,
    vi.fn(async () => {
      throw new Error('webhook trigger not found');
    }),
  );
  const before = cardText();
  await userEvent.click(part(button)!);
  await waitFor(() =>
    expect(mfToast.error).toHaveBeenCalledWith('Could not register the webhook', {
      description: 'webhook trigger not found',
    }),
  );
  await waitFor(() => expect(cardText()).toBe(before));
  expect(onChange).not.toHaveBeenCalled();
});

it.each([
  ['relative to now', '2026-07-15T11:55:00Z', 'Last delivery 5m'],
  ['verbatim when its stamp is unreadable', 'whenever', 'Last delivery whenever'],
])('reports the last delivery %s', (_name, lastDeliveryAt, text) => {
  vi.setSystemTime(new Date('2026-07-15T12:00:00Z'));
  setup({ ...TRIGGER, registration: { ...REGISTRATION, lastDeliveryAt } });
  expect(part('delivery')).toHaveTextContent(text);
});

it('copies the URL and the secret, confirming each with a toast', async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  setup(TRIGGER);
  // fireEvent, not userEvent: userEvent installs its own clipboard stub over this one.
  fireEvent.click(part('register')!);
  fireEvent.click(await screen.findByTestId('trig-webhook-copy-url'));
  fireEvent.click(await screen.findByTestId('trig-webhook-copy-secret'));
  await waitFor(() => expect(mfToast.success).toHaveBeenCalledTimes(2));
  expect(writeText.mock.calls).toEqual([[REGISTRATION.url], ['whsec_test']]);
  expect(vi.mocked(mfToast.success).mock.calls).toEqual([['Webhook URL copied'], ['Signing secret copied']]);
});
