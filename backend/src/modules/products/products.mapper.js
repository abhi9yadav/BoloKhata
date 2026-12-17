export function serializeAliases(aliases = []) {
  return JSON.stringify(aliases);
}

export function parseAliases(rawAliases) {
  if (Array.isArray(rawAliases)) {
    return rawAliases;
  }
  if (typeof rawAliases !== 'string' || !rawAliases.trim()) {
    return [];
  }
  try {
    const parsed = JSON.parse(rawAliases);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function toProductDto(product) {
  const aliases = parseAliases(product.aliases);
  const isLowStock = Boolean(
    product.isActive &&
      product.trackInventory &&
      product.stockQuantity <= product.lowStockThreshold,
  );

  return {
    id: product.id,
    name: product.name,
    category: product.category,
    aliases,
    priceInPaise: product.priceInPaise,
    stockQuantity: product.stockQuantity,
    lowStockThreshold: product.lowStockThreshold,
    trackInventory: product.trackInventory,
    unit: product.unit || 'piece',
    unitsPerPack: product.unitsPerPack ?? null,
    isActive: product.isActive,
    isLowStock,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}
