export function buildCountEvent(session, variantId, sku, quantity, finishedAt) {
  const ids = new Set(session.countedVariantIds);
  const previous = session.variantTimings.findLast((entry) => entry.variantId === variantId);
  // A retry of the same quantity must not advance the next SKU's timer.
  if (previous?.quantity === quantity) return null;
  const unitsDelta = ids.has(variantId) ? quantity - (previous?.quantity ?? quantity) : quantity;
  const startedAt = ids.size ? session.updatedAt : session.startedAt;
  const endedAt = new Date(Math.max(startedAt.getTime(), finishedAt.getTime()));
  ids.add(variantId);
  return {
    ids: [...ids],
    unitsDelta,
    timing: {
      variantId, sku, quantity,
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
      durationMs: endedAt - startedAt,
    },
  };
}
