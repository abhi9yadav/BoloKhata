export function formatPaiseToRupees(priceInPaise) {
  const paise = Number(priceInPaise);
  if (!Number.isFinite(paise)) return '₹0';
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? `₹${rupees}` : `₹${rupees.toFixed(2)}`;
}

export function paiseToInputValue(priceInPaise) {
  const paise = Number(priceInPaise);
  if (!Number.isFinite(paise)) return '';
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
}

/**
 * Converts a rupee string/number (max 2 decimal places, non-negative) into integer paise.
 * Returns null if the input is invalid.
 */
export function parseRupeesToPaise(rawValue) {
  const trimmed = String(rawValue ?? '').trim();
  if (!trimmed || !/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const paise = Math.round(Number(trimmed) * 100);
  if (!Number.isSafeInteger(paise) || paise < 0) {
    return null;
  }
  return paise;
}
