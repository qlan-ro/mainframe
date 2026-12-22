import { readFileSync, readdirSync } from 'node:fs';
import { Script } from 'node:vm';

const dir = new URL('./logic/', import.meta.url);
const script = readdirSync(dir)
  .filter((name) => name.endsWith('.js'))
  .sort()
  .map((name) => readFileSync(new URL(name, dir), 'utf8'))
  .join('\n');
const program = new Script(script + '\n({ Component, FN, PB, WM, coordAnswer, fileReply, msPublish, msSignIn, runTargets })');
const DCLogic = class { props = { mode: 'light' }; setState() {} };
export const { FN, PB, WM, coordAnswer, fileReply, msPublish, msSignIn, runTargets } = program.runInNewContext({ DCLogic });

export function simulation(start = 'joined', who = 'olivia') {
  const timers = [];
  const { Component } = program.runInNewContext({ DCLogic, setTimeout: fn => timers.push(fn) });
  const app = new Component();
  app.jumpTo(start);
  const s = app.world;
  const me = s.people[who];
  const act = (type, args) => app.act(type, { who, ...args });
  const view = (person = who) => app.renderVals()[person === 'james' ? 'd' : 'm'];
  function settle() {
    for (let count = 0; timers.length; count++) {
      if (count === 100) throw Error('Simulation did not settle');
      timers.shift()();
    }
  }
  return { s, me, act, view, settle };
}

export function removeOlivia(act) {
  act('removeOpen', { who: 'james', target: 'olivia' });
  act('removeConfirm', { who: 'james' });
}
