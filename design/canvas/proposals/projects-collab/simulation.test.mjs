import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const dir = new URL('./logic/', import.meta.url);
const script = readdirSync(dir)
  .filter((name) => name.endsWith('.js'))
  .sort()
  .map((name) => readFileSync(new URL(name, dir), 'utf8'))
  .join('\n');
const { Component, FN, PB, WM, coordAnswer, fileReply, msPublish, msSignIn, runTargets } = runInNewContext(
  script + '\n({ Component, FN, PB, WM, coordAnswer, fileReply, msPublish, msSignIn, runTargets })',
  { DCLogic: class { props = { mode: 'light' }; setState() {} }, setTimeout() {} },
);

function simulation(start = 'joined') {
  const app = new Component();
  app.jumpTo(start);
  const s = app.world;
  const me = s.people.olivia;
  const act = (type, args) => app.act(type, { who: 'olivia', ...args });
  const view = () => app.renderVals().m;
  return { s, me, act, view };
}

function removeOlivia(act) {
  act('removeOpen', { who: 'james', target: 'olivia' });
  act('removeConfirm', { who: 'james' });
  act('nav', { route: 'project', pid: PB });
}

test('removal drops the Fieldnotes worker without running its pending job on the Mac', () => {
  const { s, me, act } = simulation('workers');
  const server = s.workers.find((w) => w.kind === 'project');
  const count = me.sessions.length;
  me.fresh = { worker: server.id, prompt: 'Check the build', mode: 'job' };
  removeOlivia(act);
  act('freshStart');
  assert.ok(!runTargets(s, 'olivia').some((w) => w.id === server.id));
  assert.equal(server.sessions.length, 0);
  assert.equal(me.sessions.length, count);
  assert.equal(me.fresh.prompt, 'Check the build');
});

test('a removed member cannot reopen a Fieldnotes draft for publication in Pressbook', () => {
  const { s, me, act, view } = simulation();
  const link = coordAnswer(s, 'olivia', 'Draft a launch note', FN).acts[0];
  act(link.type, link.arg);
  const open = view().art.edit.publish;
  removeOlivia(act);
  open();
  assert.equal(view().dlg.open, false);
  assert.equal(me.priv.length, 1);
});

test('a file imported from Pressbook stays private when the project changes during review', () => {
  const { s, me, act, view } = simulation();
  const session = me.sessions.find((x) => x.pid === PB);
  act('nav', { route: 'session', sid: session.id });
  const link = fileReply(s, session, 'Write cover.md containing Printer notes').acts[1];
  act(link.type, link.arg);
  view().panel.ok();
  view().art.edit.publish();
  const confirm = view().dlg.pub.confirm;
  me.pid = FN;
  assert.equal(view().dlg.open, false);
  confirm();
  assert.ok(Object.values(s.projects).every((pj) => !pj.artifacts.some((a) => a.title === 'cover.md')));
  assert.equal(view().dlg.open, false);
  act('nav', { route: 'artifact', pid: PB, art: me.priv[0].id });
  view().art.edit.publish();
  view().dlg.pub.confirm();
  assert.equal(s.projects[PB].artifacts.at(-1).versions[0].body, 'Printer notes');
});

test('a stale shared draft action cannot publish through another project', () => {
  const { act, view, s } = simulation();
  act('nav', { route: 'artifact', art: 'brand-guide', tab: 'edit' });
  view().art.edit.startDraft();
  view().art.edit.input({ target: { value: 'New palette' } });
  view().art.edit.publish();
  const confirm = view().dlg.pub.confirm;
  act('nav', { route: 'project', pid: PB });
  confirm();
  assert.equal(s.projects[FN].artifacts[0].versions.length, 1);
  act('publishOpen', { id: 'brand-guide' });
  assert.equal(view().dlg.open, false);
});

test('a confirmation queued before removal cannot revive a quarantined edit', () => {
  const { act, view, s } = simulation();
  act('nav', { route: 'artifact', art: 'brand-guide', tab: 'edit' });
  view().art.edit.startDraft();
  view().art.edit.input({ target: { value: 'New palette' } });
  view().art.edit.publish();
  const confirm = view().dlg.pub.confirm;
  removeOlivia(act);
  confirm();
  assert.equal(s.projects[FN].artifacts[0].versions.length, 1);
  assert.equal(view().dlg.open, false);
});

test('Waymark requires a fresh comparison after each concurrent publication, even before joining Fieldnotes', () => {
  const { s, act, view } = simulation('start');
  const id = 'route-styles';
  for (const who of ['james', 'olivia']) {
    msSignIn(s, who);
    act('nav', { who, route: 'artifact', pid: WM, art: id, tab: 'edit' });
  }
  view().art.edit.startDraft();
  view().art.edit.input({ target: { value: 'Olivia’s map' } });
  const open = view().art.edit.publish;
  msPublish(s, 'james', id, 'James’s first map', 'New routes');
  open();
  assert.equal(view().dlg.open, false);
  assert.ok(view().art.edit.conflict);
  view().art.edit.publish();
  view().dlg.pub.noteInput({ target: { value: 'New map' } });
  const confirm = view().dlg.pub.confirm;
  msPublish(s, 'james', id, 'James’s second map', 'New colours');
  confirm();
  confirm();
  const versions = s.projects[WM].artifacts[0].versions;
  assert.equal(versions.length, 3);
  assert.equal(view().dlg.open, false);
  assert.ok(view().art.edit.diff.some((line) => line.text === 'James’s second map'));
  view().art.edit.publish();
  confirm();
  assert.equal(versions.length, 3);
  view().dlg.pub.confirm();
  assert.equal(versions.length, 4);
  assert.equal(versions.at(-1).body, 'Olivia’s map');
  assert.equal(versions.at(-1).note, 'New map');
});

test('same-title drafts by two authors publish as separate first versions', () => {
  const { s, act } = simulation();
  for (const who of ['james', 'olivia']) {
    const link = coordAnswer(s, who, 'Draft a launch note', FN).acts[0];
    act('publishOpen', { who, id: link.arg.art });
    act('publishConfirm', { who });
  }
  const notes = s.projects[FN].artifacts.filter((a) => a.title === 'Launch note');
  assert.equal(notes.length, 2);
  assert.notEqual(notes[0].id, notes[1].id);
  assert.ok(notes.every((a) => a.versions.length === 1 && a.versions[0].n === 1));
});

test('repeating a confirmation after a peer publishes cannot bypass review', () => {
  const { s, act, view } = simulation('conflict');
  act('setOnline', { on: true });
  view().art.edit.publish();
  const confirm = view().dlg.pub.confirm;
  act('publishOpen', { who: 'james', id: 'launch-note' });
  act('publishConfirm', { who: 'james' });
  confirm();
  confirm();
  const note = s.projects[FN].artifacts.find((a) => a.id === 'launch-note');
  assert.equal(note.versions.length, 2);
  assert.ok(view().art.edit.conflict);
  assert.match(view().art.edit.body, /Printable field sheets/);
});
