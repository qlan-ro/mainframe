import type { CatalogModel } from './config-data';

/** A list this short shows every model: folding one row away would not save a row. */
const SHORT = 5;

const VERSION = /\d+(?:\.\d+)*/;
const CONTEXT = /\s*(?:with\s+)?\(?1M(?:\s+context)?\)?/i;

/** The name without its version and context size: "Opus 5.5" and "Opus 4.6 (1M)" are both Opus. */
const kindOf = ({ label }: CatalogModel) =>
  label.replace(CONTEXT, '').replace(VERSION, '').replace(/\s+/g, ' ').trim().toLowerCase();

const versionOf = ({ label }: CatalogModel) =>
  (VERSION.exec(label.replace(CONTEXT, ''))?.[0] ?? '').split('.').map(Number);

function isNewer(a: CatalogModel, b: CatalogModel) {
  const [left, right] = [versionOf(a), versionOf(b)];
  const at = left.findIndex((part, i) => part !== (right[i] ?? 0));
  return at >= 0 ? left[at]! > (right[at] ?? 0) : false;
}

const folds = (model: CatalogModel) => model.id === 'default' || model.isOlder === true || model.group !== undefined;

/** The newest model of each kind and the one in use, in catalog order, and what waits behind "More models". */
export function shortList(models: readonly CatalogModel[], currentId: string | undefined) {
  if (models.length <= SHORT) return { shown: [...models], more: [] };
  const newest = new Map<string, CatalogModel>();
  for (const model of models) {
    if (folds(model)) continue;
    const kind = kindOf(model);
    const known = newest.get(kind);
    if (!known || isNewer(model, known)) newest.set(kind, model);
  }
  const top = new Set(newest.values());
  const isShown = (model: CatalogModel) => top.has(model) || model.id === currentId;
  return { shown: models.filter(isShown), more: models.filter((model) => !isShown(model)) };
}

const taglineOf = ({ description }: CatalogModel) => description?.split('·').slice(1).join('·').trim() || undefined;

/** What a model is good for, in the provider's words: its own, or those of another current one of its kind in `kin`. */
export function purposeOf(model: CatalogModel, kin: readonly CatalogModel[] = []): string | undefined {
  const own = taglineOf(model) ?? (model.isOlder ? undefined : model.description?.trim());
  if (own || folds(model)) return own;
  const named = kin.find((other) => !other.isOlder && kindOf(other) === kindOf(model) && taglineOf(other));
  return named && taglineOf(named);
}
