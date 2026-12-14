import { composer, confirmDialog } from './composer.mjs';

const toggle = (s, key, on, off) =>
  `<div class="setup"><span>${on[0]}</span><button type="button" data-k="${key}" data-set="${key}" aria-pressed="${Boolean(s[key])}">${s[key] ? on[1] : off}</button></div>`;

const TRY = [
  ['Hover a model, sweep its bars, click one.', 'Model and effort in one change.'],
  ['Drag the effort slider.', 'One change, on release.'],
  ['↑↓ rows, ←→ level, ↵ pick.', 'Type to search every provider.'],
  ['Tab to the slider, ←→ then ↵.', 'Esc takes it back.'],
  ['Auto in the footer, or the left control.', 'One slider. Unattended asks first; Cancel keeps the mode.'],
  ['⇧⇥ in the message field.', 'Cycles permissions, as today.'],
];

export const flowView = (
  s,
) => `<div class="frame" data-k="frame"><div class="talk" data-k="talk"><p class="me">The checkout test fails about one run in ten. Find out why.</p><p>The retry timer and the payment stub share a clock, so the stub can answer before the timer is armed. I can give the stub its own clock, or wait for the timer before the first call.</p></div>${composer(s)}${confirmDialog(s)}</div>
<aside data-k="aside"><h3>Chat</h3>${toggle(s, 'mid', ['Messages', 'Mid-chat: changes warn'], 'New chat: no warning')}${toggle(s, 'proxy', ['Model proxy', 'On: third glyph'], 'Off')}${toggle(s, 'plan', ['Plan mode', 'On'], 'Off')}${toggle(s, 'turn', ['Turn', 'Running'], 'Idle')}
<h3>Changes sent</h3><ol data-k="log" class="log" aria-live="polite">${
  s.log.length
    ? s.log
        .slice(0, 6)
        .map((line, i) => `<li data-k="l${s.log.length - i}">${line}</li>`)
        .join('')
    : '<li class="sub">None yet</li>'
}</ol>
<h3>Try</h3><dl>${TRY.map(([what, gives]) => `<dt>${what}</dt><dd>${gives}</dd>`).join('')}</dl><button type="button" class="restart" data-set="restart">Start over</button></aside>`;
