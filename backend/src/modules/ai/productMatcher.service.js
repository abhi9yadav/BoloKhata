const GENERIC_AMBIGUOUS_GROUPS = [
  {
    terms: ['cold drink', 'cold drinks', 'soft drink', 'soft drinks', 'thanda', 'ठंडा', 'कोल्ड ड्रिंक'],
    filter: (p) =>
      p.category === 'Beverages' &&
      ['coca-cola', 'thums up', 'sprite', 'sting', 'appy fizz'].includes(normalizeText(p.name)),
  },
  {
    terms: ['chips', 'चिप्स', 'lays', 'लेज'],
    filter: (p) =>
      normalizeText(p.name).includes('lays') || normalizeText(p.name).includes('chips'),
  },
  {
    terms: ['paratha', 'parathe', 'पराठा', 'पराठे'],
    filter: (p) => normalizeText(p.name).includes('paratha'),
  },
  {
    terms: ['anda', 'ande', 'egg', 'eggs', 'अंडा', 'अंडे'],
    filter: (p) =>
      normalizeText(p.name).includes('egg') || normalizeText(p.name).includes('omelette'),
  },
];

function normalizeText(value) {
  return String(value || '')
    .trim()
    .toLocaleLowerCase()
    .replace(/['’]/g, '')
    .replace(/[.!?।]+$/g, '')
    .replace(/\s+/g, ' ');
}

function normalizeInflection(value) {
  const norm = normalizeText(value);
  return norm
    .split(' ')
    .map((word) => {
      if (word.length <= 3) return word;
      if (word.endsWith('parathe')) return `${word.slice(0, -1)}a`;
      if (word.endsWith('samose')) return `${word.slice(0, -1)}a`;
      if (word === 'अंडे') return 'अंडा';
      if (word === 'पराठे') return 'पराठा';
      if (word === 'समोसे') return 'समोसा';
      if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
      if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
      return word;
    })
    .join(' ');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function computeConservativeSimilarity(queryNorm, candidateNorm) {
  if (!queryNorm || !candidateNorm) return 0;
  if (queryNorm === candidateNorm) return 1;

  if (queryNorm.length >= 4) {
    const candidateWords = candidateNorm.split(/[\s-]+/).filter(Boolean);
    if (candidateWords.includes(queryNorm)) {
      return 0.88;
    }
    if (candidateWords.some((word) => word.startsWith(queryNorm))) {
      return 0.82;
    }
  }

  if (queryNorm.length >= 4 && candidateNorm.length >= 4) {
    const dist = levenshtein(queryNorm, candidateNorm);
    const maxLen = Math.max(queryNorm.length, candidateNorm.length);
    const ratio = 1 - dist / maxLen;
    if (dist <= 2 && ratio >= 0.78) {
      return ratio;
    }
  }

  return 0;
}

function toCandidateSummary(product) {
  return {
    id: product.id,
    name: product.name,
    category: product.category,
    aliases: product.aliases || [],
    priceInPaise: product.priceInPaise,
    stockQuantity: product.stockQuantity,
    lowStockThreshold: product.lowStockThreshold,
    trackInventory: product.trackInventory,
    unit: product.unit || 'piece',
    unitsPerPack: product.unitsPerPack ?? null,
  };
}

function containsWholePhrase(haystack, needle) {
  if (!needle || haystack.length < needle.length) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(^|\\s)${escaped}(\\s|$)`, 'i');
  return pattern.test(haystack);
}

/**
 * Matches spoken/extracted product phrase against active catalogue in strict priority order:
 * 1. Normalize transcript/product names
 * 2. Exact canonical product-name matching
 * 3. Exact alias matching (with generic-term ambiguity guard)
 * 4. Longest phrase matching
 * 5. Conservative fuzzy matching
 * 6. Flag ambiguity when multiple candidates match
 */
export function matchProductPhrase(rawProductName, activeProducts = []) {
  const queryNorm = normalizeText(rawProductName);
  const queryInflected = normalizeInflection(rawProductName);

  if (!queryNorm) {
    return {
      rawProductName,
      status: 'UNMATCHED',
      matchType: null,
      product: null,
      candidates: [],
    };
  }

  // Generic ambiguous terms (e.g. "cold drink", "chips", "paratha", "anda") must ask for clarification
  // whenever multiple catalogue candidates exist.
  for (const group of GENERIC_AMBIGUOUS_GROUPS) {
    if (group.terms.includes(queryNorm) || group.terms.includes(queryInflected)) {
      const candidates = activeProducts.filter(group.filter);
      if (candidates.length > 1) {
        return {
          rawProductName,
          status: 'AMBIGUOUS',
          matchType: 'GENERIC_TERM',
          product: null,
          candidates: candidates.map(toCandidateSummary),
        };
      }
    }
  }

  // 2. Exact canonical product-name matching
  const exactNameMatches = activeProducts.filter(
    (product) => normalizeText(product.name) === queryNorm,
  );
  if (exactNameMatches.length === 1) {
    return {
      rawProductName,
      status: 'MATCHED',
      matchType: 'EXACT_NAME',
      product: toCandidateSummary(exactNameMatches[0]),
      candidates: [],
    };
  }
  if (exactNameMatches.length > 1) {
    return {
      rawProductName,
      status: 'AMBIGUOUS',
      matchType: 'EXACT_NAME',
      product: null,
      candidates: exactNameMatches.map(toCandidateSummary),
    };
  }

  // 3. Exact alias matching (normalized + singular/plural inflection)
  const aliasMatches = activeProducts.filter((product) =>
    (product.aliases || []).some((alias) => {
      const aliasNorm = normalizeText(alias);
      const aliasInflected = normalizeInflection(alias);
      return aliasNorm === queryNorm || aliasInflected === queryInflected;
    }),
  );
  if (aliasMatches.length === 1) {
    return {
      rawProductName,
      status: 'MATCHED',
      matchType: 'EXACT_ALIAS',
      product: toCandidateSummary(aliasMatches[0]),
      candidates: [],
    };
  }
  if (aliasMatches.length > 1) {
    return {
      rawProductName,
      status: 'AMBIGUOUS',
      matchType: 'EXACT_ALIAS',
      product: null,
      candidates: aliasMatches.map(toCandidateSummary),
    };
  }

  // 4. Longest phrase matching (prevents "Egg Maggi" -> "Simple Maggi" or "Chola Samosa" -> "Samosa")
  const phraseCandidates = [];
  for (const product of activeProducts) {
    const terms = [product.name, ...(product.aliases || [])];
    let bestTermLen = 0;

    for (const term of terms) {
      const termNorm = normalizeText(term);
      const termInflected = normalizeInflection(term);
      if (
        (termNorm.length >= 3 &&
          (containsWholePhrase(queryNorm, termNorm) ||
            containsWholePhrase(queryInflected, termInflected))) ||
        (queryNorm.length >= 3 &&
          (containsWholePhrase(termNorm, queryNorm) ||
            containsWholePhrase(termInflected, queryInflected)))
      ) {
        const matchedLen = Math.min(termNorm.length, queryNorm.length);
        // Prefer exact phrase containment of a longer product term inside query
        const scoreLen = containsWholePhrase(queryNorm, termNorm)
          ? termNorm.length * 10
          : matchedLen;
        if (scoreLen > bestTermLen) {
          bestTermLen = scoreLen;
        }
      }
    }

    if (bestTermLen > 0) {
      phraseCandidates.push({ product, score: bestTermLen });
    }
  }

  if (phraseCandidates.length > 0) {
    phraseCandidates.sort((a, b) => b.score - a.score);
    const topScore = phraseCandidates[0].score;
    const winners = phraseCandidates.filter((entry) => entry.score === topScore);

    if (winners.length === 1) {
      return {
        rawProductName,
        status: 'MATCHED',
        matchType: 'LONGEST_PHRASE',
        product: toCandidateSummary(winners[0].product),
        candidates: [],
      };
    }

    return {
      rawProductName,
      status: 'AMBIGUOUS',
      matchType: 'LONGEST_PHRASE',
      product: null,
      candidates: winners.map((entry) => toCandidateSummary(entry.product)),
    };
  }

  // 5. Conservative fuzzy matching
  const scored = [];
  for (const product of activeProducts) {
    const terms = [product.name, ...(product.aliases || [])];
    let bestScore = 0;
    for (const term of terms) {
      const score = Math.max(
        computeConservativeSimilarity(queryNorm, normalizeText(term)),
        computeConservativeSimilarity(queryInflected, normalizeInflection(term)),
      );
      if (score > bestScore) {
        bestScore = score;
      }
    }
    if (bestScore >= 0.78) {
      scored.push({ product, score: bestScore });
    }
  }

  if (scored.length === 0) {
    return {
      rawProductName,
      status: 'UNMATCHED',
      matchType: null,
      product: null,
      candidates: [],
    };
  }

  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0].score;
  const closeCandidates = scored.filter((entry) => topScore - entry.score <= 0.12);

  if (closeCandidates.length === 1) {
    return {
      rawProductName,
      status: 'MATCHED',
      matchType: 'FUZZY',
      product: toCandidateSummary(closeCandidates[0].product),
      candidates: [],
    };
  }

  return {
    rawProductName,
    status: 'AMBIGUOUS',
    matchType: 'FUZZY',
    product: null,
    candidates: closeCandidates.map((entry) => toCandidateSummary(entry.product)),
  };
}

export function matchCommandItems(items = [], activeProducts = []) {
  return items.map((item) => {
    const match = matchProductPhrase(item.productName, activeProducts);
    return {
      ...match,
      quantity: item.quantity,
      unitType: item.unitType || 'UNIT',
      packUnitLabel: item.packUnitLabel || null,
      ...(item.action ? { action: item.action } : {}),
    };
  });
}
