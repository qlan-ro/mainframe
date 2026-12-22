import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FN, PB, coordAnswer, removeOlivia, simulation } from './simulation.mjs';

const change = value => ({ target: { value } });

test('a local conversation survives removal but cannot read new project knowledge', () => {
  const { s, act, view, settle } = simulation();
  act('newChat', { pid: FN });
  view().fresh.input(change('What button colour should I use?'));
  view().fresh.start();
  settle();
  assert.match(view().sess.messages.at(-1).text, /Moss green/);
  removeOlivia(act);
  coordAnswer(s, 'james', 'Save to project knowledge: Violet for all buttons', FN);
  view().sess.input(change('What button colour should I use?'));
  view().sess.send();
  settle();
  const reply = view().sess.messages.at(-1);
  assert.ok(reply.agent);
  assert.doesNotMatch(reply.text, /Violet/);
});

test('removal leaves personal worker setup running through provider sign-in', () => {
  const { act, view, settle } = simulation();
  act('nav', { route: 'account' });
  view().acct.addWorker();
  view().dlg.wz.toggleAuth();
  view().dlg.wz.next();
  view().dlg.wz.next();
  settle();
  assert.ok(view().dlg.wz.authOpen);
  view().dlg.wz.auth[0].signin();
  removeOlivia(act);
  settle();
  assert.ok(view().dlg.worker);
  view().dlg.wz.auth[1].skip();
  settle();
  assert.ok(view().dlg.wz.done);
  assert.equal(view().acct.workers[0].status, 'Ready');
});

test('removal closes a project preview and preserves a form in another project', () => {
  const { act, view } = simulation();
  view().set.instructions();
  assert.ok(view().panel.open);
  removeOlivia(act);
  assert.equal(view().panel.open, false);

  const other = simulation();
  other.act('nav', { route: 'settings', pid: PB });
  other.view().set.instructions();
  other.view().panel.fields[0].set(change('Check print margins'));
  removeOlivia(other.act);
  assert.ok(other.view().panel.open);
  other.view().panel.ok();
  other.view().set.instructions();
  assert.equal(other.view().panel.fields[0].value, 'Check print margins');
});

function brandDraft(view, act, body = 'Pre-removal edit') {
  act('nav', { route: 'artifact', pid: FN, art: 'brand-guide', tab: 'edit' });
  view().art.edit.startDraft();
  view().art.edit.input(change(body));
}

function signInAgain(act, settle) {
  act('signout');
  act('setOnline', { on: true });
  act('signinOpen');
  act('signinStart');
  settle();
}

test('offline removal survives clearing the cache and rejoining cannot publish the old edit', () => {
  const { s, act, view, settle } = simulation('workers');
  brandDraft(view, act);
  act('setOnline', { on: false });
  removeOlivia(act);
  signInAgain(act, settle);
  act('inviteOpen', { who: 'james' });
  act('inviteConfirm', { who: 'james' });
  const project = s.projects[FN];
  act('inviteRespond', { id: project.invites.at(-1).id, accept: true });
  assert.equal(view().proj.name, 'Fieldnotes');
  act('publishOpen', { id: 'brand-guide' });
  assert.equal(view().dlg.open, false);
  assert.equal(view().set.workers.length, 0);
  assert.ok(view().toasts.some(t => /restore.*worker/i.test(t.text)));
  assert.match(view().set.workerNote, /restore.*worker/i);
  view('james').set.workers[0].actions.find(a => a.label.startsWith('Restore')).run();
  view('james').panel.ok();
  assert.equal(view().set.workers.length, 1);
  assert.doesNotMatch(view().set.workerNote, /restore/i);
  brandDraft(view, act, 'Fresh edit');
  view().art.edit.publish();
  view().dlg.pub.confirm();
  assert.equal(project.artifacts[0].versions.at(-1).body, 'Fresh edit');
});

test('signing out offline with membership intact preserves a draft', () => {
  const { act, view, settle } = simulation();
  brandDraft(view, act);
  act('setOnline', { on: false });
  signInAgain(act, settle);
  act('nav', { route: 'artifact', pid: FN, art: 'brand-guide', tab: 'edit' });
  assert.equal(view().art.edit.body, 'Pre-removal edit');
});

test('an offline coordinator reply uses only the last synced knowledge', () => {
  const { s, act, view, me, settle } = simulation();
  me.coordDraft = 'Which button colour should I use?';
  view().proj.coordSend();
  act('setOnline', { on: false });
  coordAnswer(s, 'james', 'Save to project knowledge: Violet for all buttons', FN);
  settle();
  assert.match(view().proj.coord.at(-1).text, /Moss green/);
});

test('Plan Today drops a revoked task and saves each remaining note on its own item', () => {
  const { act, view } = simulation('later');
  view('james').proj.tasks.find(t => t.id === 'FN-15').open();
  view('james').tasks.rows.find(t => t.id === 'FN-15').assign(change('olivia'));
  view().home.assigned.find(t => t.id === 'FN-15').add();
  view().home.todoInput(change('Buy envelopes'));
  view().home.todoAdd();
  const plan = () => view().home.extras.find(a => a.label.startsWith('Plan Today')).run();
  plan();
  const field = label => view().panel.fields.find(f => f.label === label);
  const revoked = view().panel.fields.find(f => f.label.startsWith('FN-15 '));
  revoked.set(change('Review plans'));
  field('Buy envelopes').set(change('A4'));
  removeOlivia(act);
  revoked.set(change('Late edit'));
  assert.equal(field(revoked.label), undefined);
  assert.equal(field('Buy envelopes').value, 'A4');
  view().panel.ok();
  plan();
  assert.equal(field('Buy envelopes').value, 'A4');
  assert.ok(!view().home.todos.some(t => t.text === revoked.label));
});
