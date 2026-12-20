const sideToggle = (who, name) => `<div class="lab-group"><span class="lab-label">${name}’s Mac</span>
<button type="button" class="lab-seg {{demo.${who}.cls}}" aria-pressed="{{demo.${who}.online}}" onClick="{{demo.${who}.toggle}}"><span class="lab-dot" aria-hidden="true"></span>{{demo.${who}.label}}</button>
<span class="lab-meta">{{demo.${who}.account}}</span></div>`;

export function demoBar() {
  return `<header class="lab" aria-label="Simulation controls">
<div class="lab-title"><h1>Projects, bots and artifacts</h1><p>Two Mainframe apps on one simulated Mainframe Cloud. Both windows are live. Fictional people, data and replies. Nothing leaves this canvas.</p></div>
<div class="lab-controls">
<div class="lab-group"><label class="lab-label" for="lab-ms">Jump to</label>
<select id="lab-ms" class="lab-select" value="{{demo.pick}}" onChange="{{demo.setPick}}"><sc-for list="{{demo.milestones}}" as="ms" hint-placeholder-count="5"><option value="{{ms.value}}">{{ms.label}}</option></sc-for></select>
<button type="button" class="lab-btn" onClick="{{demo.jump}}">Go</button>
<button type="button" class="lab-btn" onClick="{{demo.reset}}">Reset</button><button type="button" class="lab-btn" onClick="{{demo.empty}}">Start empty</button></div>
${sideToggle('james', 'James')}
${sideToggle('olivia', 'Olivia')}
<sc-if value="{{demo.hasWorkers}}" hint-placeholder-val="{{false}}"><div class="lab-group"><span class="lab-label">Workers</span>
<sc-for list="{{demo.workers}}" as="wk" hint-placeholder-count="1"><button type="button" class="lab-seg {{wk.cls}}" onClick="{{wk.toggle}}"><span class="lab-dot" aria-hidden="true"></span>{{wk.name}} · {{wk.label}}</button></sc-for></div></sc-if>
<sc-for list="{{demo.approvals}}" as="ap" hint-placeholder-count="0"><div class="lab-group"><b>{{ap.label}}</b><button class="lab-btn" onClick="{{ap.approve}}">Approve once</button><button class="lab-btn" onClick="{{ap.deny}}">Deny</button></div></sc-for>
<div class="lab-group"><label class="lab-check"><input type="checkbox" checked="{{demo.failPairing}}" onChange="{{demo.toggleFail}}">Fail the next worker registration</label></div>
<div class="lab-group"><button type="button" class="lab-btn" aria-pressed="{{demo.dark}}" onClick="{{demo.toggleTheme}}">Theme · {{demo.themeLabel}}</button></div>
</div>
</header>`;
}

export function persona(name, mac, side) {
  return `<p class="persona"><span class="persona-face" aria-hidden="true">${name[0]}</span><b>${name}</b><span>${mac}</span><span class="persona-net {{demo.${side}.cls}}">{{demo.${side}.label}}</span><button type="button" class="lab-btn" onClick="{{demo.${side}.switchDevice}}">{{demo.${side}.deviceLabel}}</button></p>`;
}

export function cloudLog() {
  return `<footer class="cloud" aria-label="Simulation activity">
<p class="cloud-head"><b>Simulation activity</b><span>{{demo.summary}}</span><span class="cloud-clock">Clock {{demo.clock}}</span></p>
<ol class="cloud-log" aria-live="polite"><sc-for list="{{demo.log}}" as="lg" hint-placeholder-count="3"><li><span class="cloud-time">{{lg.time}}</span>{{lg.text}}</li></sc-for></ol>
</footer>`;
}
