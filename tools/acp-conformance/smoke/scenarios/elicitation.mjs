// A question from the agent, seen by a client that advertised the standard
// `capabilities.elicitation.form` and by one that advertised nothing.

import { check, expectEqual } from '../expect.mjs';
import {
  CANCELLED_OUTCOME,
  expectCancelRequest,
  expectFrame,
  expectRequest,
  FORM_CAPABILITIES,
  isState,
  sharedSession,
} from './flow-steps.mjs';
import { finishWork, startTurn } from './turns.mjs';

const TEXT_ANSWER = 'ACP conformance answer';
const choicesOf = (property) => property.enum ?? property.oneOf?.map((o) => o.const);
const itemChoicesOf = (items = {}) => items.enum ?? items.anyOf?.map((o) => o.const);

/** A value a user could submit for one form property, or undefined when the type is not renderable. */
function valueFor(property) {
  const choices = choicesOf(property);
  if (property.type === 'string') return choices ? choices[0] : TEXT_ANSWER.slice(0, property.maxLength ?? Infinity);
  if (property.type === 'boolean') return true;
  if (property.type === 'number') return property.minimum ?? 0;
  if (property.type === 'integer') return Math.ceil(property.minimum ?? 0);
  if (property.type === 'array') return itemChoicesOf(property.items)?.slice(0, 1);
  return undefined;
}

/** Checks the restricted form schema a client must be able to render and fills it in. */
function fillForm(schema) {
  check(schema?.type === 'object', 'requestedSchema is an object schema', () => JSON.stringify(schema));
  const properties = Object.entries(schema.properties ?? {});
  check(properties.length > 0, 'The form has at least one field');
  const required = schema.required ?? [];
  const missing = required.filter((name) => !(name in schema.properties));
  check(missing.length === 0, 'Every required entry names a form property', () => missing.join());
  const both = properties.filter(([, p]) => p.enum && p.oneOf).map(([name]) => name);
  check(both.length === 0, 'No form property sets both enum and oneOf', () => both.join());
  const select = properties.find(([, p]) => choicesOf(p)?.length || itemChoicesOf(p.items)?.length);
  check(select, "The form carries the question's choices as a select field", () => JSON.stringify(schema));
  const content = {};
  for (const [name, property] of properties.filter(([n]) => required.includes(n) || n === select[0])) {
    const value = valueFor(property);
    check(value !== undefined, `Form field ${name} has a type a client can render`, () => JSON.stringify(property));
    content[name] = value;
  }
  return content;
}

async function formAnswer(ctx) {
  const roles = { owner: FORM_CAPABILITIES };
  const { owner: forms, observer: plain, sessionId } = await sharedSession(ctx, 'elicitation', roles);
  const plainStart = plain.mark;
  const turn = await startTurn(ctx, forms, sessionId, 'ACP conformance: ask the fixture question');
  const asked = 'A client that advertised elicitation.form receives the question as an elicitation/create form';
  const form = await expectRequest(forms, 'elicitation/create', sessionId, asked, turn.start);
  expectEqual(form.params.mode, 'form', 'The question is a form-mode elicitation');
  check(!('requestId' in form.params), 'A session-scoped form omits requestId');
  const content = fillForm(form.params.requestedSchema);
  const fallback = 'A client without form support receives the question as a permission request instead';
  const plainGate = await expectRequest(plain, 'session/request_permission', sessionId, fallback, plainStart);
  const blocked = 'While foreground work waits on the question the session reports requires_action';
  await expectFrame(forms, isState(sessionId, 'requires_action'), blocked, { from: turn.runningIndex });
  const answeredAt = forms.mark;
  forms.respond(form.id, { action: 'accept', content });
  const withdrawn = 'A question answered on one connection is withdrawn on the others with $/cancel_request';
  await expectCancelRequest(plain, plainGate.id, withdrawn, plainStart);
  plain.respond(plainGate.id, CANCELLED_OUTCOME);
  const resumed = 'Once the form is answered, foreground work reports running again';
  await expectFrame(forms, isState(sessionId, 'running'), resumed, { from: answeredAt });
  const idle = await finishWork(ctx, forms, sessionId, answeredAt);
  expectEqual(idle.stopReason, 'end_turn', 'The answered turn ends with idle end_turn');
  const unadvertised = plain.incoming().filter(({ message }) => message.method === 'elicitation/create');
  expectEqual(unadvertised.length, 0, 'The agent never sends elicitation/create to a client that did not advertise it');
  const doubled = forms.incoming(turn.start).filter(({ message }) => message.method === 'session/request_permission');
  expectEqual(doubled.length, 0, 'A client that renders forms receives the question once, as a form');
}

export default [{ id: 'elicitation.form', spec: 'elicitation#form-mode', run: formAnswer }];
