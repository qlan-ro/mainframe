/**
 * Pure shaping of the adapters' catalogs into what the model picker shows: one tile per adapter,
 * and one per labelled group an adapter carries (an endpoint such as CLIProxyAPI rides on its
 * adapter, so moving to it is a model change, not a provider switch).
 */
import type { AdapterInfo, AdapterModel } from '@qlan-ro/mainframe-types';
import { matchCatalogModel } from '@/lib/model-catalog';
import { modelChoices } from '@/lib/cli-model';

export interface PickerSource {
  /** The adapter id, or `adapter/group` for a group. */
  id: string;
  adapterId: string;
  name: string;
  group?: string;
  installed: boolean;
  models: AdapterModel[];
}

export interface PickerRow {
  key: string;
  adapterId: string;
  model: AdapterModel;
}

export interface PickerSection {
  id: 'main' | 'older' | 'hits' | 'favourites';
  label?: string;
  rows: PickerRow[];
}

export const rowKey = (adapterId: string, modelId: string) => `${adapterId}\n${modelId}`;
/** The row a held model has while another one is selected: a full id shares the row of its catalog name. */
export function heldRowKey(adapter: AdapterInfo | null, adapterId: string, modelId: string): string {
  const match = matchCatalogModel(adapter?.models ?? [], modelId);
  return rowKey(adapterId, match && !match.contextVariant ? match.model.id : modelId);
}
export const groupSlug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const toRows = (adapterId: string, models: AdapterModel[]): PickerRow[] =>
  models.map((model) => ({ key: rowKey(adapterId, model.id), adapterId, model }));

/**
 * `active` is the chat's adapter with its CLI row resolved, and `selectedId` the model it holds:
 * a saved model the catalog no longer lists still gets its row.
 */
export function pickerSources(adapters: AdapterInfo[], active: AdapterInfo | null, selectedId: string): PickerSource[] {
  return adapters.flatMap((adapter) => {
    const own = adapter.id === active?.id;
    const models = modelChoices(own ? active : adapter, own ? selectedId : '');
    const groups = new Map<string, AdapterModel[]>();
    for (const model of models) if (model.group) groups.set(model.group, [...(groups.get(model.group) ?? []), model]);
    const base = { adapterId: adapter.id, installed: adapter.installed };
    return [
      { ...base, id: adapter.id, name: adapter.name, models: models.filter((model) => !model.group) },
      ...[...groups].map(([group, rows]) => ({
        ...base,
        id: `${adapter.id}/${groupSlug(group)}`,
        name: group,
        group,
        models: rows,
      })),
    ];
  });
}

/** The tile's models: current ones first, older ones folded below. */
export function sourceSections(source: PickerSource): PickerSection[] {
  const rows = toRows(source.adapterId, source.models);
  return [
    { id: 'main' as const, rows: rows.filter((row) => !row.model.isOlder) },
    { id: 'older' as const, label: 'Older models', rows: rows.filter((row) => row.model.isOlder) },
  ].filter((section) => section.rows.length > 0);
}

/** Every word of the query, in any order, across every installed source, folded models too. */
export function searchRows(sources: PickerSource[], query: string): PickerRow[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return sources
    .filter((source) => source.installed)
    .flatMap((source) => toRows(source.adapterId, source.models))
    .filter(({ model }) => words.every((word) => `${model.label} ${model.id}`.toLowerCase().includes(word)));
}

/** Favourites in the order they were starred; one the catalogs no longer list is dropped. */
export function favouriteRows(sources: PickerSource[], keys: readonly string[]): PickerRow[] {
  const all = new Map(
    sources.flatMap((source) => toRows(source.adapterId, source.models)).map((row) => [row.key, row]),
  );
  return keys.flatMap((key) => all.get(key) ?? []);
}

/** The source a row belongs to, for its mark. */
export function sourceOf(sources: PickerSource[], row: PickerRow): PickerSource | undefined {
  return sources.find((source) => source.adapterId === row.adapterId && source.group === row.model.group);
}
