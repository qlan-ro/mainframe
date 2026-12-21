import { icon } from './icons.mjs';

export const actions = (path) => `<div class="extra-actions"><sc-for list="{{${path}}}" as="op" hint-placeholder-count="0"><button type="button" class="{{op.cls}}" onClick="{{op.run}}">{{op.label}}</button></sc-for></div>`;

export function panel() {
  return `<sc-if value="{{P.panel.open}}" hint-placeholder-val="{{false}}">
<div class="scrim"><div class="dialog" role="dialog" aria-modal="true" aria-label="{{P.panel.title}}">
<div class="dialog-head"><h2>{{P.panel.title}}</h2><button class="icon-btn" aria-label="Close" onClick="{{P.panel.cancel}}">${icon('close')}</button></div>
<p class="muted description">{{P.panel.intro}}</p>
<sc-for list="{{P.panel.fields}}" as="fld" hint-placeholder-count="1">
<label class="field form-row"><span>{{fld.label}}</span>
<sc-if value="{{fld.plain}}" hint-placeholder-val="{{true}}"><input value="{{fld.value}}" onChange="{{fld.set}}"></sc-if>
<sc-if value="{{fld.multiline}}" hint-placeholder-val="{{false}}"><textarea rows="4" value="{{fld.value}}" onChange="{{fld.set}}"></textarea></sc-if>
<sc-if value="{{fld.pick}}" hint-placeholder-val="{{false}}"><select class="select" value="{{fld.value}}" onChange="{{fld.set}}"><sc-for list="{{fld.options}}" as="opt" hint-placeholder-count="1"><option value="{{opt.value}}">{{opt.label}}</option></sc-for></select></sc-if>
</label></sc-for>
<sc-if value="{{P.panel.hasError}}" hint-placeholder-val="{{false}}"><p role="alert" class="form-warning">{{P.panel.error}}</p></sc-if>
<div class="dialog-actions"><button class="btn" onClick="{{P.panel.cancel}}">Cancel</button><button class="btn btn-primary" onClick="{{P.panel.ok}}">{{P.panel.submit}}</button></div>
</div></div></sc-if>`;
}
