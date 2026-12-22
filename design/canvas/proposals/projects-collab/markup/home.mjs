import { actions } from './extra.mjs';
import { icon } from './icons.mjs';
import { thread, composer } from './parts.mjs';

export function myWork() {
  return `<sc-if value="{{P.r.mywork}}" hint-placeholder-val="{{true}}">
<div class="split">
<section class="pane pane-scroll" aria-label="My Work">
<div class="pane-head"><h2>Today</h2><span class="meta grow">{{P.home.openCount}} · private to you</span>${actions('P.home.extras')}</div>
<sc-if value="{{P.home.hasInvites}}" hint-placeholder-val="{{false}}">
<sc-for list="{{P.home.invites}}" as="iv" hint-placeholder-count="1">
<div class="card card-invite">
<p class="card-title">{{iv.text}}</p>
<p class="muted">Accept to see shared tasks, published artifacts, project knowledge and sessions shared with the whole project. Nothing private from either of you is shared.</p>
<div class="row-actions"><button type="button" class="btn" onClick="{{iv.decline}}">Decline</button><button type="button" class="btn btn-primary" onClick="{{iv.accept}}">Accept and join</button></div>
</div>
</sc-for>
</sc-if>
<ul class="todo-list">
<sc-for list="{{P.home.todos}}" as="td" hint-placeholder-count="3">
<li class="todo {{td.doneCls}}"><label><input type="checkbox" checked="{{td.done}}" onChange="{{td.toggle}}"><span class="grow">{{td.text}}</span></label><sc-if value="{{td.hasProject}}" hint-placeholder-val="{{false}}"><span class="tag">{{td.project}}</span></sc-if></li>
</sc-for>
</ul>
<div class="add-row"><label class="sr" for="{{P.side}}-todo">New item for today</label><input id="{{P.side}}-todo" placeholder="Add an item for today" value="{{P.home.newTodo}}" onChange="{{P.home.todoInput}}" onKeyDown="{{P.home.todoKey}}"><button type="button" class="btn" onClick="{{P.home.todoAdd}}" disabled="{{P.home.cantAdd}}">Add</button></div>
<div class="pane-head pane-head-gap"><h2>Assigned to me</h2><span class="meta">Across projects</span></div>
<sc-if value="{{P.home.hasAssigned}}" hint-placeholder-val="{{false}}">
<ul class="rows">
<sc-for list="{{P.home.assigned}}" as="as" hint-placeholder-count="1">
<li class="list-row"><span class="mono">{{as.id}}</span><span class="grow">{{as.title}}</span><span class="meta">{{as.status}}</span><sc-if value="{{as.added}}" hint-placeholder-val="{{false}}"><span class="meta">On Today</span></sc-if><sc-if value="{{as.canAdd}}" hint-placeholder-val="{{true}}"><button type="button" class="btn btn-small" onClick="{{as.add}}">Add to Today</button></sc-if></li>
</sc-for>
</ul>
</sc-if>
<sc-if value="{{P.home.noAssigned}}" hint-placeholder-val="{{true}}"><p class="empty">{{P.home.assignedEmpty}}</p></sc-if>
</section>
<section class="pane pane-chat" aria-label="Personal assistant">
<div class="pane-head">${icon('bot')}<h2>Personal assistant</h2><span class="meta">${icon('lock', 'ic-s')}Private · {{P.home.asstHost}}</span></div>
${thread('P.home.asst', { label: 'Personal assistant conversation', busy: 'P.home.asstBusy', busyText: 'Assistant is replying…' })}
${composer({ id: 'asst', label: 'Message your assistant', value: 'P.home.asstDraft', input: 'P.home.asstInput', key: 'P.home.asstKey', send: 'P.home.asstSend', cant: 'P.home.asstCant', placeholder: 'P.home.asstPlaceholder', off: 'P.home.asstOff', chips: 'P.home.chips' })}
</section>
</div>
</sc-if>`;
}

function overview() {
  return `<section class="pane pane-scroll" aria-label="Project overview">
<div class="proj-title"><span class="tile tile-lg" aria-hidden="true">{{P.proj.letter}}</span><div><h2>{{P.proj.name}}</h2><p class="meta">{{P.proj.subtitle}}</p></div></div>
<div class="ov-grid">
<div class="card ov-wide"><h3>Needs attention</h3>
<sc-if value="{{P.proj.hasAttention}}" hint-placeholder-val="{{false}}"><sc-for list="{{P.proj.attention}}" as="at" hint-placeholder-count="1"><button type="button" class="list-row list-btn" onClick="{{at.on}}"><span class="dot dot-warn" aria-hidden="true"></span><span class="grow">{{at.text}}</span></button></sc-for></sc-if>
<sc-if value="{{P.proj.noAttention}}" hint-placeholder-val="{{true}}"><p class="empty">Nothing needs you right now.</p></sc-if>
</div>
<div class="card"><h3>Tasks<span class="meta">{{P.proj.taskCount}}</span><button class="link-btn" onClick="{{P.proj.allTasks}}">All tasks</button></h3>
<sc-for list="{{P.proj.tasks}}" as="tk" hint-placeholder-count="3"><button type="button" class="list-row list-btn" onClick="{{tk.open}}">${icon('tasks')}<span class="mono">{{tk.id}}</span><span class="grow">{{tk.title}}</span><span class="meta">{{tk.who}}</span></button></sc-for>

</div>
<div class="card"><h3>Artifacts<button class="link-btn" onClick="{{P.proj.allAssets}}">All artifacts</button></h3>
<sc-for list="{{P.proj.assets}}" as="as" hint-placeholder-count="1"><button type="button" class="list-row list-btn" onClick="{{as.on}}">${icon('file')}<span class="grow">{{as.title}}</span><span class="meta">{{as.meta}}</span></button></sc-for>
<sc-if value="{{P.proj.hasPriv}}" hint-placeholder-val="{{false}}"><button type="button" class="list-row list-btn" onClick="{{P.proj.privOn}}">${icon('lock')}<span class="grow muted">{{P.proj.privNote}}</span></button></sc-if>

</div>
<sc-if value="{{P.proj.hasActivity}}" hint-placeholder-val="{{true}}"><div class="card"><h3>Activity</h3>
<sc-for list="{{P.proj.activity}}" as="ac" hint-placeholder-count="3"><div class="list-row"><span class="meta tab-num">{{ac.time}}</span><span class="grow"><b>{{ac.who}}</b> {{ac.text}}</span></div></sc-for>
</div></sc-if>

</div>
</section>`;
}

export function projectHome() {
  return `<sc-if value="{{P.r.project}}" hint-placeholder-val="{{false}}">
<div class="split split-home">
${overview()}
<section class="pane pane-chat" aria-label="{{P.proj.botLabel}}">
<div class="pane-head">${icon('sparkle')}<h2>{{P.proj.bot}}</h2><span class="meta">${icon('lock', 'ic-s')}Private · {{P.proj.coordHost}}</span></div>
${thread('P.proj.coord', { label: 'Conversation with {{P.proj.bot}}', busy: 'P.proj.coordBusy', busyText: '{{P.proj.botBusy}}' })}
${composer({ id: 'coord', send: 'P.proj.coordSend', cant: 'P.proj.coordCant', placeholder: 'P.proj.coordPlaceholder', off: 'P.proj.coordOff', foot: `<div class="coord-tools"><sc-for list="{{P.proj.actions}}" as="op" hint-placeholder-count="2"><button type="button" class="quiet" title="{{op.label}}" aria-label="{{op.label}}" onClick="{{op.run}}">
<sc-if value="{{op.attach}}" hint-placeholder-val="{{false}}">${icon('plus')}</sc-if>
<sc-if value="{{op.mention}}" hint-placeholder-val="{{false}}">${icon('at')}<span class="sr">Mention</span></sc-if>
<sc-if value="{{op.text}}" hint-placeholder-val="{{true}}">{{op.label}}</sc-if></button></sc-for></div>` })}
</section>
</div>
</sc-if>`;
}

export function tasks() {
  return `<sc-if value="{{P.r.tasks}}" hint-placeholder-val="{{false}}">
<section class="pane pane-scroll pane-full issues" aria-label="Tasks">
<div class="pane-head"><h2>Tasks</h2><span class="meta grow">{{P.tasks.note}}</span><button class="btn" onClick="{{P.tasks.create}}">New issue</button></div>
<div class="task-table" role="list"><div class="task-columns"><span>Issue</span><span>Assignee</span><span>Status</span></div>
<sc-for list="{{P.tasks.rows}}" as="tr" hint-placeholder-count="4">
<div class="task" role="listitem">
<div class="task-row">
<button type="button" class="task-open" aria-expanded="{{tr.expanded}}" onClick="{{tr.toggle}}">${icon('down','ic-s')}<span class="mono">{{tr.id}}</span><span class="grow">{{tr.title}}</span><span class="meta">{{tr.commentCount}}</span></button>
<label class="sel-wrap"><span class="sr">Assignee for {{tr.id}}</span><select class="select select-assignee" value="{{tr.assignee}}" onChange="{{tr.assign}}" disabled="{{P.tasks.readOnly}}"><sc-for list="{{P.tasks.people}}" as="pp" hint-placeholder-count="2"><option value="{{pp.value}}">{{pp.label}}</option></sc-for></select></label>
<label class="sel-wrap"><span class="sr">Status for {{tr.id}}</span><select class="select select-status" value="{{tr.status}}" onChange="{{tr.setStatus}}" disabled="{{P.tasks.readOnly}}"><option value="To do">To do</option><option value="In progress">In progress</option><option value="In review">In review</option><option value="Done">Done</option></select></label>
</div>
<sc-if value="{{tr.open}}" hint-placeholder-val="{{false}}">
<div class="task-detail">
<sc-for list="{{tr.comments}}" as="cm" hint-placeholder-count="1"><p class="comment"><b>{{cm.by}}</b><span class="meta">{{cm.time}}</span>{{cm.text}}</p></sc-for>
<div class="add-row"><input aria-label="Comment on {{tr.id}}" placeholder="Comment on {{tr.id}}" value="{{tr.draft}}" onChange="{{tr.draftInput}}" disabled="{{P.tasks.readOnly}}"><button type="button" class="btn" onClick="{{tr.comment}}" disabled="{{tr.cant}}">Comment</button></div>
</div>
</sc-if>
</div>
</sc-for>
</div>
</section>
</sc-if>`;
}
