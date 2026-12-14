// Gates of the self-test mock agent: one request per connection observing
// the session, under one id; the first answer wins, the other holders get
// `$/cancel_request`, and a stop withdraws every holder's copy.

const FORM_FIELD = 'widget';

function permissionParams(sessionId, gate) {
  const subject = { type: 'tool_call', toolCall: { toolCallId: gate.toolCallId } };
  return { sessionId, title: gate.title, subject, options: gate.options };
}

/** A question as the standard form a client that advertised `elicitation.form` renders. */
function formParams(sessionId, gate) {
  const oneOf = gate.choices.map((choice) => ({ const: choice, title: choice }));
  const requestedSchema = {
    type: 'object',
    properties: { [FORM_FIELD]: { type: 'string', title: gate.title, oneOf } },
    required: [FORM_FIELD],
  };
  return { sessionId, mode: 'form', message: gate.title, toolCallId: gate.toolCallId, requestedSchema };
}

/** A question for a client without forms: each choice as an option, plus a skip. */
function choiceOptions(gate) {
  const choices = gate.choices.map((name, i) => ({ optionId: `choice-${i}`, name, kind: 'allow_once' }));
  return [...choices, { optionId: 'reject-once', name: 'Skip', kind: 'reject_once' }];
}

export class MockGates {
  constructor(defects) {
    this.defects = defects;
    this.open = new Map();
    this.withdrawn = new Map();
    this.counter = 0;
  }

  /** Sends the gate to every viewer of `session`; resolves with the first answer, or `{ cancelled: true }`. */
  ask(session, gate) {
    const id = `gate-${(this.counter += 1)}`;
    return new Promise((resolve) => {
      const entry = { id, session, gate, holders: new Set(), resolve };
      this.open.set(id, entry);
      for (const viewer of session.viewers) this.#deliver(entry, viewer);
    });
  }

  #deliver(entry, viewer) {
    const { id, session, gate } = entry;
    entry.holders.add(viewer);
    if (gate.choices && viewer.forms) {
      return viewer.send({ id, method: 'elicitation/create', params: formParams(session.id, gate) });
    }
    if (gate.choices && this.defects.has('form-to-plain-client')) {
      viewer.send({ id: `${id}-form`, method: 'elicitation/create', params: formParams(session.id, gate) });
    }
    const options = gate.choices ? choiceOptions(gate) : gate.options;
    return viewer.send({
      id,
      method: 'session/request_permission',
      params: permissionParams(session.id, { ...gate, options }),
    });
  }

  /** A client's answer: the first one settles the gate, any later one is dropped. */
  answer(viewer, id, result) {
    const late = this.withdrawn.get(id);
    if (late) return void late.gate.onLate?.(result);
    const entry = this.open.get(id);
    if (!entry || !entry.holders.has(viewer)) return;
    entry.holders.delete(viewer);
    this.#settle(entry, { result }, !this.defects.has('gate-kept-elsewhere'));
  }

  /** A stop: every open gate of `session` is withdrawn from every holder. */
  withdraw(session) {
    for (const entry of [...this.open.values()].filter((e) => e.session === session)) {
      if (this.defects.has('late-answer-resumes')) this.withdrawn.set(entry.id, entry);
      this.#settle(entry, { cancelled: true }, !this.defects.has('cancel-keeps-gates'));
    }
  }

  /** Viewers leaving the session stop holding its gates. */
  forget(viewer) {
    for (const entry of this.open.values()) entry.holders.delete(viewer);
  }

  #settle(entry, outcome, notify) {
    this.open.delete(entry.id);
    if (notify) {
      for (const holder of entry.holders) holder.send({ method: '$/cancel_request', params: { requestId: entry.id } });
    }
    entry.resolve(outcome);
  }
}
