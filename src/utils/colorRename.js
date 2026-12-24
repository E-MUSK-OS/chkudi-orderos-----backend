// Older options stored a name in value, sometimes with the swatch in label.
export function colorRename(oldValue, oldLabel, value, label) {
  const name = (label, value) =>
    [label, value].map(s => s?.trim()).find(s => s && !s.startsWith("#"));
  const before = name(oldLabel, oldValue);
  const after = name(label, value);
  if (!after) return [];
  // A previous update may have copied the swatch to product/material attributes.
  return [...new Set([before, oldValue])]
    .filter(from => from && from !== after)
    .map(from => [from, after]);
}
