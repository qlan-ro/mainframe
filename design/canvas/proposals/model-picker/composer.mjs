import { EFFORTS, FEATURES, permission } from './catalog.mjs';
import { icon } from './icons.mjs';
import { carried, current, modelMenu, permissionMenu } from './picker.mjs';

export const effortWord = (s) => {
  const { level } = carried(s, current(s));
  return level && !s.unknown ? EFFORTS[level] : '';
};

export const permissionName = (s) => {
  const label = permission(s.effective ?? s.perm).label;
  return s.plan ? `Planning<span class="sub"> · then ${label}</span>` : label;
};

export const permissionTone = (s) =>
  s.plan ? 'plan' : (s.effective ?? s.perm) === 'yolo' ? 'chip' : (permission(s.effective ?? s.perm).tone ?? '');

export const mismatch = (s) => (s.effective ? '<i class="differs"></i>' : '');

const used = (s) => (s.mid ? 38 : 0);

/** One chip for model and permissions: the narrow composer's only control. */
const both = (s) =>
  `<button type="button" class="tb" data-k="both" data-act="open" data-id="model" data-tone="${permissionTone(s)}" ${s.open ? 'data-open' : ''} aria-label="Model and permissions"><span class="two">${(s.width ?? 400) < 320 ? '' : `<span class="tx">${current(s).label}&nbsp;·&nbsp;</span>`}<span class="pm">${permissionName(s)}</span></span>${mismatch(s)}</button>`;

/** The owner's chosen layout: add and permissions on the left; context, model, dictation and voice on the right. */
function left(s, menu) {
  if (s.narrow) return '';
  return `<span class="anchor" data-k="anchor">${s.open === 'perm' ? menu : ''}<button type="button" class="tb pm" data-k="perm" data-act="open" data-id="perm" data-tone="${permissionTone(s)}" ${s.open === 'perm' ? 'data-open' : ''} aria-haspopup="dialog" aria-expanded="${s.open === 'perm'}">${permissionName(s)}${mismatch(s)}</button></span>`;
}

function right(s, menu) {
  if (s.narrow) return both(s);
  const effort = effortWord(s);
  return `<span class="ring" data-k="ring" role="img" aria-label="${used(s)}% of context used" title="${used(s)}% of context used" style="--used:${used(s) / 100}"></span>
<span class="anchor end" data-k="manchor">${s.open === 'model' ? menu : ''}<button type="button" class="tb" data-k="model" data-act="open" data-id="model" ${s.open === 'model' ? 'data-open' : ''} ${s.turn ? 'aria-disabled="true"' : ''} aria-haspopup="dialog" aria-expanded="${s.open === 'model'}"><span class="tx"><span>${current(s).label}</span>${effort ? `<span class="sub"> ${effort}</span>` : ''}</span></button></span>
<button type="button" class="tb round" data-k="mic" aria-label="Dictate, prototype only" title="Dictation: prototype only">${icon('mic', 16)}</button>`;
}

const voice = (s) =>
  s.turn
    ? `<button type="button" class="voice is-stop" data-k="send" aria-label="Stop"><b></b></button>`
    : `<button type="button" class="voice" data-k="send" aria-label="Voice, prototype only" title="Voice: prototype only. Typing turns it into Send.">${icon('audio-lines', 16)}</button>`;

export function composer(s, menu = s.open === 'model' ? modelMenu(s) : s.open === 'perm' ? permissionMenu(s) : '') {
  const hint = s.turn
    ? 'Queue a message for when the agent finishes…'
    : s.mid
      ? 'Reply to the agent…'
      : 'Ask anything, @ to mention, / for actions';
  return `<div class="cmp" data-k="cmp" style="width:${s.width ?? 740}px">${s.narrow ? menu : ''}${s.tip ? `<span class="tip${s.tipEnd ? ' is-end' : ''}" data-k="tip" role="status">${s.tip}</span>` : ''}
<div class="card" data-k="card"><textarea data-k="field" data-act="field" rows="1" placeholder="${hint}" aria-label="Message"></textarea>
<div class="bar" data-k="bar"><button type="button" class="tb round" data-k="add" aria-label="Add">${icon('plus', 16)}</button>${left(s, menu)}<span class="gap"></span>${right(s, menu)}${voice(s)}</div></div></div>`;
}

const SUBJECT = { model: 'model', effort: 'effort', both: 'model and effort' };
export const subject = (change) => SUBJECT[change.kind] ?? FEATURES[change.kind].name;

/** The two questions that exist today, over the menu that asked. */
export function confirmDialog(s) {
  if (!s.confirm) return '';
  if (s.confirm === 'yolo')
    return `<div class="scrim" data-k="scrim"><div class="dlg ask-run" data-k="yolo" role="alertdialog" aria-label="Run this session unattended?"><h4>Run this session unattended?</h4><p>The agent will run commands, edit files and use the network without asking you. It stops only when the turn ends or you stop it.</p><div class="act"><button type="button" class="btn line" data-act="cancel">Cancel</button><button type="button" class="btn warn" data-act="confirm">Run unattended</button></div></div></div>`;
  const what = subject(s.confirm);
  return `<div class="scrim" data-k="scrim"><div class="dlg" data-k="tuning" role="alertdialog" aria-label="Change ${what} for this session?"><h4>Change ${what} for this session?</h4><p>Changing model or reasoning effort will invalidate cached context, so your next message re-sends the conversation (~84k tokens) as new input, contributing to your usage or cost.</p><label class="chk"><input type="checkbox" data-act="suppress">Don't warn again</label><div class="act"><button type="button" class="btn line" data-act="cancel">Cancel</button><button type="button" class="btn blue" data-act="confirm">Change ${what}</button></div></div></div>`;
}
