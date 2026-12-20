import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FN, simulation } from './simulation.mjs';

const change = value => ({ target: { value } });

function designerPocket() {
  const sim = simulation('team');
  sim.act('switchDevice');
  sim.view().phone.groups.flatMap(g => g.rows).find(r => r.label === 'Shared Designer').open();
  return sim;
}

test('Pocket refuses private files in a shared bot conversation', () => {
  const { act, view } = designerPocket();
  view().compose.toggleFile();
  act('phoneAttach', { name: 'brief.md' });
  assert.equal(view().compose.hasFile, false);
  assert.equal(view().compose.fileMenu, false);
  view().phone.back();
  view().phone.groups[0].rows[0].open();
  view().compose.toggleFile();
  view().compose.examples[0].choose();
  assert.equal(view().compose.attached, 'brief.md');
});

test('a stale Pocket attachment blocks sending to a shared bot and preserves the question', () => {
  const { me, view } = designerPocket();
  const before = view('james').sess.messages.length;
  me.pocket.files = { [me.pocket.key]: { name: 'brief.md', body: 'Private brief' } };
  view().phone.input(change('Check this'));
  view().phone.send();
  assert.equal(view('james').sess.messages.length, before);
  assert.equal(view().phone.draft, 'Check this');
  view().compose.remove();
  view().phone.send();
  assert.equal(view('james').sess.messages.at(-1).text, 'Check this');
});

for (const source of ['direct session', 'Home']) {
  test('Shared Designer remembers a launch button instruction from ' + source + ' for James', () => {
    const { s, me, act, view, settle } = simulation('team');
    const bot = s.specialists.find(b => b.shared);
    const instruction = 'Remember to use red for launch buttons';
    if (source === 'Home') {
      act('nav', { route: 'project', pid: FN });
      me.mention = bot;
      me.coordDraft = '\uFFFC ' + instruction;
      view().proj.coordSend();
      assert.match(view().panel.intro, /Remember to use red/);
      view().panel.ok();
    } else {
      view().sess.input(change(instruction));
      view().sess.send();
    }
    settle();
    act('openBot', { who: 'james', pid: FN, bot });
    view('james').fresh.input(change('Which colour for launch buttons?'));
    view('james').fresh.start();
    settle();
    assert.match(view('james').sess.messages.at(-1).text, /use red/i);
  });
}

function home(start = 'joined') {
  const sim = simulation(start, 'james');
  sim.act('nav', { route: 'project', pid: FN });
  const ask = (question = 'Have Iris review the palette') => {
    sim.me.coordDraft = question;
    sim.view().proj.coordSend();
    sim.settle();
    return sim.view().proj.coord.at(-1);
  };
  const jobs = () => sim.me.sessions.filter(x => x.kind === 'specialist');
  return { ...sim, ask, jobs };
}

test('Ask first waits for approval, honours decline and ignores stale decisions', () => {
  const { ask, jobs, view, settle } = home();
  const proposal = ask();
  assert.equal(jobs().length, 0);
  assert.deepEqual(Array.from(proposal.acts, a => a.label), ['Approve', 'Decline']);
  proposal.acts[1].run();
  proposal.acts[0].run();
  assert.equal(jobs().length, 0);
  const approve = ask().acts[0].run;
  approve();
  approve();
  settle();
  assert.equal(jobs().length, 1);
  assert.equal(view().proj.coord.at(-1).name, 'Iris');
  assert.match(view().proj.coord.at(-1).text, /contrast/i);
});

test('Manual waits for a handoff and forwards only the selected reference and task', () => {
  const { ask, jobs, view } = home();
  view().set.modes.find(m => m.name === 'Manual').choose();
  view().proj.actions.find(a => a.attach).run();
  view().panel.ok();
  const proposal = ask();
  assert.equal(jobs().length, 0);
  assert.equal(proposal.acts.length, 1);
  assert.match(proposal.acts[0].label, /Hand off to Iris/);
  proposal.acts[0].run();
  assert.equal(jobs().length, 1);
  const child = jobs()[0];
  assert.equal(child.messages.length, 2);
  assert.match(child.messages[0].text, /review the palette/i);
  assert.match(child.messages[1].text, /Rangers lose signal/);
});

function automatic(view) {
  view().set.modes.find(m => m.name.startsWith('Automatic')).choose();
  assert.ok(view().panel.open);
  const [jobs, payer] = view().panel.fields;
  jobs.set(change('1'));
  view().panel.ok();
  assert.ok(view().panel.hasError);
  payer.set(change('James'));
  view().panel.ok();
  assert.equal(view().panel.open, false);
}

test('Automatic requires a payer, charges only a started job and asks when exhausted', () => {
  const { ask, jobs, view, act, s } = home('later');
  automatic(view);
  const iris = view().set.privateBots.find(bot => bot.label === 'Iris');
  iris.home.select(change('w-james'));
  const server = s.workers.find(w => w.id === 'w-james');
  act('workerOnline', { wid: server.id, on: false });
  ask();
  assert.equal(server.sessions.length, 0);
  act('workerOnline', { wid: server.id, on: true });
  ask();
  assert.equal(server.sessions.length, 1);
  assert.ok(view().proj.coord.some(m => /James/.test(m.text) && /0 .*left/.test(m.text)));
  const next = ask('Have Kit review the palette');
  assert.match(next.text, /allowance/i);
  assert.equal(jobs().length, 0);
  next.acts.find(a => a.label === 'Approve').run();
  assert.equal(jobs().length, 1);
});

for (const mode of ['Ask first', 'Manual', 'Automatic']) {
  test('a private @mention starts immediately without spending in ' + mode, () => {
    const { ask, jobs, view, me, s } = home(mode === 'Automatic' ? 'later' : 'joined');
    if (mode === 'Automatic') automatic(view);
    else {
      assert.equal(view().set.modes.length, 2);
      view().set.modes.find(m => m.name === mode).choose();
    }
    me.mention = s.specialists.find(b => b.name === 'Iris');
    me.coordDraft = '\uFFFC Review the palette';
    view().proj.coordSend();
    assert.equal(jobs().length, 1);
    assert.equal(view().panel.open, false);
    if (mode === 'Automatic') {
      ask();
      assert.equal(jobs().length, 2);
    }
  });
}

test('a proposal cannot send a reference to a different worker after a settings change', () => {
  const { ask, view, s } = home('team');
  view().proj.actions.find(a => a.attach).run();
  view().panel.ok();
  const proposal = ask();
  view().set.privateBots.find(bot => bot.label === 'Iris').home.select(change('w-james'));
  proposal.acts[0].run();
  assert.equal(s.workers.find(w => w.id === 'w-james').sessions.length, 0);
});

test('a shared @mention still requires audience review and rejects a private attachment', () => {
  const { me, view, s } = home('team');
  const server = s.workers.find(w => w.id === 'w-proj');
  view().proj.actions.find(a => a.attach).run();
  view().panel.ok();
  me.mention = s.specialists.find(b => b.shared);
  me.coordDraft = '\uFFFC Review the palette';
  view().proj.coordSend();
  assert.equal(view().panel.open, false);
  assert.equal(server.sessions.length, 1);
  view().proj.actions.find(a => a.label.includes('Interview notes')).run();
  view().proj.coordSend();
  assert.match(view().panel.intro, /project and worker access/);
  assert.equal(server.sessions.length, 1);
  view().panel.ok();
  assert.equal(server.sessions.length, 2);
});
