// Ported from `packages/ui/src/lib/model-catalog.ts` (desktop); keep the two in sync.
type CatalogEntry = { id: string; resolvedModel?: string };

const withoutContext = (id: string) => id.replace(/\[1m\]$/i, '');
const namespaceOf = (id: string) => id.slice(0, id.lastIndexOf('/') + 1);

/** The catalog row a model id names: its own row, the alias that resolves to it, or its only context variant. */
export function matchCatalogModel<M extends CatalogEntry>(models: M[], modelId: string): M | undefined {
  const exact =
    models.find((model) => model.id === modelId) ??
    models.find(
      (model) =>
        model.id !== 'default' && namespaceOf(model.id) === namespaceOf(modelId) && model.resolvedModel === modelId,
    );
  if (exact) return exact;
  const variants = models.filter(
    (model) =>
      model.id !== 'default' &&
      namespaceOf(model.id) === namespaceOf(modelId) &&
      [model.id, model.resolvedModel].some((id) => id && withoutContext(id) === withoutContext(modelId)),
  );
  return variants.length === 1 ? variants[0] : undefined;
}
