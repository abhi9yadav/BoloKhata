function normalizeText(value) {
  return String(value || '')
    .trim()
    .toLocaleLowerCase()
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

  // Token-level containment for short phrase queries (e.g. "coca" vs "coca-cola" or "paratha" vs "aloo paratha")
  if (queryNorm.length >= 3) {
    const candidateWords = candidateNorm.split(/[\s-]+/).filter(Boolean);
    if (candidateWords.includes(queryNorm)) {
      return 0.88;
    }
    if (candidateWords.some((word) => word.startsWith(queryNorm) && queryNorm.length >= 4)) {
      return 0.82;
    }
  }

  // Bounded Levenshtein only for phrases >= 4 chars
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
    trackInventory: product.trackInventory,
  };
}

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

  // 1. Exact normalized product name match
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

  // 2. Exact normalized alias match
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

  // 3. Conservative fuzzy matching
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
      ...(item.action ? { action: item.action } : {}),
    };
  });
}
