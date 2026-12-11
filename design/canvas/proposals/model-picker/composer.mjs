import { EFFORTS, FEATURES, permission } from './catalog.mjs';
import { icon } from './icons.mjs';
import { carried, current, modelMenu, permissionMenu } from './picker.mjs';

export const effortWord = (s) => {
  const { level } = carried(s, s.adapter, current(s));
  return level && !s.unknown ? EFFORTS[level] : '';
};

const permissionName = (s) => {
  const label = permission(s.effective ?? s.perm).label;
  return s.plan ? `Planning<span class="sub"> · then ${label}</span>` : label;
};

const permissionTone = (s) =>
  s.plan ? 'plan' : (s.effective ?? s.perm) === 'yolo' ? 'chip' : (permission(s.effective ?? s.perm).tone ?? '');

const mismatch = (s) => (s.effective ? '<i class="differs"></i>' : '');

function controls(s, menu) {
  const model = `<i class="dot" data-provider="${s.adapter}"></i><span class="tx"><span>${current(s).label}</span><span class="sub"> ${effortWord(s)}</span></span>`;
  if (s.narrow)
    return `<button type="button" class="tb" data-k="both" data-act="open" data-id="model" data-tone="${permissionTone(s)}" ${s.open ? 'data-open' : ''} aria-label="Model and permissions"><i class="dot" data-provider="${s.adapter}"></i><span class="two">${(s.width ?? 400) < 320 ? '' : `<span class="tx">${current(s).label}&nbsp;·&nbsp;</span>`}<span class="pm">${permissionName(s)}</span></span>${mismatch(s)}</button>`;
  return `<button type="button" class="tb" data-k="model" data-act="open" data-id="model" ${s.open === 'model' ? 'data-open' : ''} ${s.turn ? 'aria-disabled="true"' : ''} aria-haspopup="dialog" aria-expanded="${s.open === 'model'}">${model}${s.turn ? '' : icon('chevron-down', 12)}</button>
<span class="anchor" data-k="anchor">${menu}<button type="button" class="tb pm" data-k="perm" data-act="open" data-id="perm" data-tone="${permissionTone(s)}" ${s.open === 'perm' ? 'data-open' : ''} aria-haspopup="dialog" aria-expanded="${s.open === 'perm'}">${icon(s.plan ? 'list-checks' : 'shield', 16)}<span>${permissionName(s)}</span>${mismatch(s)}${icon('chevron-down', 12)}</button></span>`;
}

export function composer(s, menu = s.open === 'model' ? modelMenu(s) : s.open === 'perm' ? permissionMenu(s) : '') {
  const anchored = s.open === 'perm' && !s.narrow;
  const hint = s.turn
    ? 'Queue a message for when the agent finishes…'
    : s.mid
      ? 'Reply to the agent…'
      : 'Ask anything, @ to mention, / for actions';
  return `<div class="cmp" data-k="cmp" style="width:${s.width ?? 740}px">${anchored ? '' : menu}${s.tip ? `<span class="tip" data-k="tip" role="status">${s.tip}</span>` : ''}
<div class="card" data-k="card"><textarea data-k="field" data-act="field" rows="1" placeholder="${hint}" aria-label="Message"></textarea>
<div class="bar" data-k="bar"><button type="button" class="tb round" data-k="add" aria-label="Add">${icon('plus', 16)}</button>${controls(s, anchored ? menu : '')}<span class="gap"></span><span class="ctx">${s.mid ? '38%' : '0%'} context</span><button type="button" class="send${s.turn ? ' is-stop' : ''}" data-k="send" aria-label="${s.turn ? 'Stop' : 'Send'}">${s.turn ? '<b></b>' : icon('arrow-up', 16)}</button></div></div></div>`;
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
