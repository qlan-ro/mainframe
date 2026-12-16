import { icon } from './icons.mjs';
import { diff } from './parts.mjs';

export function library() {
  return `<sc-if value="{{P.r.artifacts}}" hint-placeholder-val="{{false}}">
<section class="pane pane-scroll pane-full" aria-label="Artifacts">
<div class="pane-head"><h2>Shared folders</h2><span class="meta">{{P.lib.sharedNote}}</span></div>
<div class="folders">
<sc-for list="{{P.lib.folders}}" as="fo" hint-placeholder-count="3">
<div class="card"><h3>${icon('folder')}{{fo.name}}</h3>
<sc-for list="{{fo.items}}" as="it" hint-placeholder-count="1"><button type="button" class="list-row list-btn" onClick="{{it.on}}">${icon('file')}<span class="grow">{{it.title}}<small class="meta block">{{it.kind}}</small></span><span class="meta">{{it.meta}}</span><sc-if value="{{it.hasDraft}}" hint-placeholder-val="{{false}}"><span class="chip">Your draft</span></sc-if></button></sc-for>
<sc-if value="{{fo.empty}}" hint-placeholder-val="{{false}}"><p class="empty">Nothing published here yet.</p></sc-if>
</div>
</sc-for>
</div>
<div class="pane-head pane-head-gap"><h2>Private</h2><span class="meta">${icon('lock', 'ic-s')}Only you · drafts agents made for you</span></div>
<sc-if value="{{P.lib.hasPriv}}" hint-placeholder-val="{{false}}"><div class="card">
<sc-for list="{{P.lib.priv}}" as="pv" hint-placeholder-count="1"><button type="button" class="list-row list-btn" onClick="{{pv.on}}">${icon('lock')}<span class="grow">{{pv.title}}</span><span class="meta">{{pv.kind}}</span></button></sc-for>
</div></sc-if>
<sc-if value="{{P.lib.noPriv}}" hint-placeholder-val="{{true}}"><p class="empty">No private drafts. Ask Atlas to draft something.</p></sc-if>
</section>
</sc-if>`;
}

function preview() {
  return `<sc-if value="{{P.art.t.preview}}" hint-placeholder-val="{{true}}">
<sc-if value="{{P.art.preview.old}}" hint-placeholder-val="{{false}}"><p class="banner">${icon('history')}<span class="grow">{{P.art.preview.oldText}}</span><button type="button" class="btn btn-small" onClick="{{P.art.preview.backToLatest}}">Show latest</button></p></sc-if>
<sc-if value="{{P.art.preview.draftHint}}" hint-placeholder-val="{{false}}"><p class="banner banner-quiet">${icon('lock')}<span>Readers see the published version. Your private draft is in Edit.</span></p></sc-if>
<sc-if value="{{P.art.preview.md}}" hint-placeholder-val="{{true}}"><article class="doc">
<sc-for list="{{P.art.preview.blocks}}" as="bk" hint-placeholder-count="4">
<sc-if value="{{bk.h1}}" hint-placeholder-val="{{false}}"><h3 class="doc-h1">{{bk.text}}</h3></sc-if>
<sc-if value="{{bk.h2}}" hint-placeholder-val="{{false}}"><h4 class="doc-h2">{{bk.text}}</h4></sc-if>
<sc-if value="{{bk.li}}" hint-placeholder-val="{{false}}"><p class="doc-li">{{bk.text}}</p></sc-if>
<sc-if value="{{bk.p}}" hint-placeholder-val="{{true}}"><p class="doc-p">{{bk.text}}</p></sc-if>
</sc-for>
</article></sc-if>
<sc-if value="{{P.art.preview.html}}" hint-placeholder-val="{{false}}">
<div class="proto">
<p class="proto-bar"><span class="proto-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="mono">index.html</span><span class="meta">Preview · scripts off</span></p>
<div class="proto-page"><p class="proto-logo">Fieldnotes</p><h3>{{P.art.preview.page.h1}}</h3><p>{{P.art.preview.page.p}}</p><span class="proto-cta">{{P.art.preview.page.button}}</span></div>
</div>
<p class="meta files">Files in this version: <sc-for list="{{P.art.preview.files}}" as="fl" hint-placeholder-count="3"><span class="mono file-chip">{{fl}}</span></sc-for></p>
</sc-if>
</sc-if>`;
}

function edit() {
  return `<sc-if value="{{P.art.t.edit}}" hint-placeholder-val="{{false}}">
<sc-if value="{{P.art.edit.removed}}" hint-placeholder-val="{{false}}"><div class="card card-warn"><p class="card-title">You no longer have access to Fieldnotes</p><p class="muted">This draft is still on your Mac, but it can’t be published to Fieldnotes. Keep it as a personal artifact if you want to reuse it.</p><div class="row-actions"><button type="button" class="btn" onClick="{{P.art.edit.keepPersonal}}">Keep as a personal artifact</button></div></div></sc-if>
<sc-if value="{{P.art.edit.needsDraft}}" hint-placeholder-val="{{false}}"><div class="card"><p class="card-title">Edit privately, then publish</p><p class="muted">Readers keep seeing the published version until you publish an update.</p><div class="row-actions"><button type="button" class="btn btn-primary" onClick="{{P.art.edit.startDraft}}">{{P.art.edit.startLabel}}</button></div></div></sc-if>
<sc-if value="{{P.art.edit.conflict}}" hint-placeholder-val="{{false}}">
<div class="card card-warn" role="alert"><p class="card-title">${icon('alert')}Published version changed</p><p class="muted">{{P.art.edit.conflictText}}</p>
<p class="meta">Changes from {{P.art.edit.latestLabel}} to your draft</p>${diff('P.art.edit.diff')}
<div class="row-actions"><button type="button" class="btn" onClick="{{P.art.edit.theirs}}">Replace my draft with {{P.art.edit.latestLabel}}</button><button type="button" class="btn btn-primary" onClick="{{P.art.edit.mine}}">Keep my text on top of {{P.art.edit.latestLabel}}</button></div>
</div>
</sc-if>
<sc-if value="{{P.art.edit.canEdit}}" hint-placeholder-val="{{false}}">
<p class="meta">${icon('lock', 'ic-s')}{{P.art.edit.baseText}}</p>
<label class="sr" for="{{P.side}}-draft">Draft text</label>
<textarea id="{{P.side}}-draft" class="editor" value="{{P.art.edit.body}}" onChange="{{P.art.edit.input}}"></textarea>
<sc-if value="{{P.art.edit.cantPublish}}" hint-placeholder-val="{{false}}"><p class="hint">{{P.art.edit.blocked}}</p></sc-if>
<div class="row-actions">
<sc-if value="{{P.art.edit.hasDraft}}" hint-placeholder-val="{{false}}"><button type="button" class="btn" onClick="{{P.art.edit.discard}}">Discard draft</button></sc-if>
<button type="button" class="btn btn-primary" onClick="{{P.art.edit.publish}}" disabled="{{P.art.edit.cantPublish}}">${icon('share')}Review and publish</button>
</div>
</sc-if>
</sc-if>`;
}

function history() {
  return `<sc-if value="{{P.art.t.history}}" hint-placeholder-val="{{false}}">
<ul class="rows">
<sc-for list="{{P.art.history.versions}}" as="vr" hint-placeholder-count="2">
<li class="list-row"><b class="mono">{{vr.n}}</b><span class="grow">{{vr.note}}<small class="meta block">{{vr.by}} · {{vr.time}}</small></span><sc-if value="{{vr.isLatest}}" hint-placeholder-val="{{false}}"><span class="chip">Latest</span></sc-if><button type="button" class="btn btn-small" onClick="{{vr.view}}">Preview</button><sc-if value="{{vr.canRestore}}" hint-placeholder-val="{{false}}"><button type="button" class="btn btn-small" onClick="{{vr.restore}}">Restore…</button></sc-if></li>
</sc-for>
</ul>
<sc-if value="{{P.art.history.multi}}" hint-placeholder-val="{{false}}">
<div class="compare-head"><h3>Compare</h3>
<label class="sel-wrap"><span class="sr">From version</span><select class="select select-from" value="{{P.art.history.a}}" onChange="{{P.art.history.setA}}"><sc-for list="{{P.art.history.options}}" as="op" hint-placeholder-count="2"><option value="{{op.value}}">{{op.label}}</option></sc-for></select></label>
<span class="meta">to</span>
<label class="sel-wrap"><span class="sr">To version</span><select class="select select-to" value="{{P.art.history.b}}" onChange="{{P.art.history.setB}}"><sc-for list="{{P.art.history.options}}" as="op" hint-placeholder-count="2"><option value="{{op.value}}">{{op.label}}</option></sc-for></select></label>
<span class="meta tab-num">{{P.art.history.summary}}</span></div>
${diff('P.art.history.diff')}
</sc-if>
</sc-if>`;
}

function comments() {
  return `<sc-if value="{{P.art.t.comments}}" hint-placeholder-val="{{false}}">
<sc-for list="{{P.art.comments.list}}" as="cm" hint-placeholder-count="1"><p class="comment"><b>{{cm.by}}</b><span class="meta">{{cm.time}} · {{cm.v}}</span>{{cm.text}}</p></sc-for>
<sc-if value="{{P.art.comments.empty}}" hint-placeholder-val="{{false}}"><p class="empty">No comments yet.</p></sc-if>
<div class="add-row"><label class="sr" for="{{P.side}}-acom">Comment</label><input id="{{P.side}}-acom" placeholder="{{P.art.comments.placeholder}}" value="{{P.art.comments.draft}}" onChange="{{P.art.comments.input}}" disabled="{{P.art.comments.off}}"><button type="button" class="btn" onClick="{{P.art.comments.add}}" disabled="{{P.art.comments.cant}}">Comment</button></div>
</sc-if>`;
}

const tabBtn = (k, label, ic) => `<button type="button" role="tab" class="tab {{P.art.tabs.${k}.cls}}" aria-selected="{{P.art.tabs.${k}.sel}}" onClick="{{P.art.tabs.${k}.on}}">${icon(ic)}${label}</button>`;

export function artifact() {
  return `<sc-if value="{{P.r.artifact}}" hint-placeholder-val="{{false}}">
<sc-if value="{{P.art.ok}}" hint-placeholder-val="{{true}}">
<section class="pane pane-scroll pane-full" aria-label="Artifact">
<div class="art-head">
<button type="button" class="icon-btn" aria-label="Back to artifacts" onClick="{{P.art.back}}">${icon('folder')}</button>
<div class="grow"><h2>{{P.art.title}}</h2><p class="meta">{{P.art.kind}} · {{P.art.status}}</p></div>
<sc-if value="{{P.art.hasChip}}" hint-placeholder-val="{{false}}"><span class="{{P.art.chipCls}}">{{P.art.chip}}</span></sc-if>
</div>
<sc-if value="{{P.art.isShared}}" hint-placeholder-val="{{true}}"><p class="stable-link">${icon('link', 'ic-s')}<span class="mono">{{P.art.link}}</span><span class="meta">Stable link · always opens the latest published version</span></p></sc-if>
<sc-if value="{{P.art.isPrivate}}" hint-placeholder-val="{{false}}"><p class="stable-link">${icon('lock', 'ic-s')}<span class="meta">No link yet. Publishing gives it a stable link that members can open.</span></p></sc-if>
<div class="tabs" role="tablist" aria-label="Artifact views">
${tabBtn('preview', 'Preview', 'eye')}${tabBtn('edit', 'Edit', 'pencil')}
<sc-if value="{{P.art.isShared}}" hint-placeholder-val="{{true}}">${tabBtn('history', 'History', 'history')}${tabBtn('comments', 'Comments {{P.art.commentCount}}', 'chat')}</sc-if>
</div>
<div class="tab-body">
${preview()}${edit()}${history()}${comments()}
</div>
</section>
</sc-if>
<sc-if value="{{P.art.missing}}" hint-placeholder-val="{{false}}"><div class="empty-state"><h2>This artifact isn’t available</h2><p class="muted">It may be private to someone else, or your access changed.</p></div></sc-if>
</sc-if>`;
}
