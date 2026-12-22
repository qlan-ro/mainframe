import { icon } from './icons.mjs';

export const botChip = name => `<span class="bot-token" contentEditable="false" data-directive-type="bot">${icon('at')}<span>${name}</span></span>`;

export function mentionField() {
  return `<span class="token-source" hidden>${botChip('')}</span>
<sc-if value="{{P.proj.editor.open}}" hint-placeholder-val="{{false}}">
<div class="mention-list" id="{{P.side}}-mentions" role="listbox" aria-label="Bots">
<sc-for list="{{P.proj.editor.items}}" as="choice" hint-placeholder-count="1">
<button type="button" class="menu-line" role="option" tabIndex="-1" id="{{choice.id}}" aria-label="{{choice.label}}" aria-selected="{{choice.selected}}"
onMouseDown="{{P.proj.editor.hold}}" onMouseMove="{{choice.hover}}" onClick="{{choice.pick}}">
${icon('bot')}<span>{{choice.name}}</span><small>{{choice.hint}}</small></button>
</sc-for></div></sc-if>
<div role="textbox" class="mention-field" id="{{P.side}}-coord" contentEditable="{{P.proj.editor.enabled}}" ref="{{P.proj.editor.ref}}"
aria-label="{{P.proj.botAsk}}" aria-multiline="true" aria-autocomplete="list" aria-controls="{{P.side}}-mentions" aria-activedescendant="{{P.proj.editor.active}}"
data-empty="{{P.proj.editor.empty}}" data-placeholder="{{P.proj.coordPlaceholder}}" onInput="{{P.proj.editor.input}}" onKeyDown="{{P.proj.editor.key}}"
onKeyUp="{{P.proj.editor.cursor}}" onClick="{{P.proj.editor.blur}}" onBlur="{{P.proj.editor.blur}}" onPaste="{{P.proj.editor.paste}}"></div>`;
}
