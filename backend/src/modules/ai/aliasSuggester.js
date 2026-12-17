const COMMON_WORD_TRANSLITERATIONS = new Map([
  ['amul', 'अमूल'],
  ['lassi', 'लस्सी'],
  ['mango', 'मैंगो'],
  ['shake', 'शेक'],
  ['milk', 'मिल्क'],
  ['cold', 'कोल्ड'],
  ['coffee', 'कॉफी'],
  ['tea', 'चाय'],
  ['chai', 'चाय'],
  ['paneer', 'पनीर'],
  ['poha', 'पोहा'],
  ['idli', 'इडली'],
  ['dosa', 'डोसा'],
  ['vada', 'वड़ा'],
  ['bread', 'ब्रेड'],
  ['butter', 'बटर'],
  ['toast', 'टोस्ट'],
  ['sandwich', 'सैंडविच'],
  ['burger', 'बर्गर'],
  ['roll', 'रोल'],
  ['paratha', 'पराठा'],
  ['maggi', 'मैगी'],
  ['biscuit', 'बिस्कुट'],
  ['chips', 'चिप्स'],
  ['soda', 'सोडा'],
  ['juice', 'जूस'],
  ['frooti', 'फ्रूटी'],
  ['maaza', 'माज़ा'],
  ['pepsi', 'पेप्सी'],
  ['water', 'पानी'],
  ['ice', 'आइस'],
  ['cream', 'क्रीम'],
  ['chocolate', 'चॉकलेट'],
  ['cake', 'केक'],
  ['samosa', 'समोसा'],
  ['kachori', 'कचौड़ी'],
  ['patty', 'पैटी'],
  ['patties', 'पैटीज'],
  ['omelette', 'ऑमलेट'],
]);

/**
 * Generates practical English, Hinglish, and Hindi alias suggestions for a new product name.
 */
export function suggestMultilingualAliases(productName, extraAliases = []) {
  const cleanName = String(productName || '').trim();
  if (!cleanName) return [];

  const suggestions = [...extraAliases];
  const lower = cleanName.toLocaleLowerCase();
  suggestions.push(lower);

  const words = lower.split(/\s+/).filter(Boolean);
  const hindiWords = words.map((word) => COMMON_WORD_TRANSLITERATIONS.get(word)).filter(Boolean);
  if (hindiWords.length === words.length && hindiWords.length > 0) {
    suggestions.push(hindiWords.join(' '));
  }

  // Add short tail noun if multi-word (e.g., "Amul Lassi" -> "lassi")
  if (words.length >= 2) {
    const lastWord = words[words.length - 1];
    if (lastWord.length >= 4) {
      suggestions.push(lastWord);
      const hindiLast = COMMON_WORD_TRANSLITERATIONS.get(lastWord);
      if (hindiLast) suggestions.push(hindiLast);
    }
  }

  const seen = new Set([lower]);
  const deduped = [];
  for (const alias of suggestions) {
    const trimmed = String(alias || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(trimmed);
    }
  }

  return deduped.slice(0, 12);
}
