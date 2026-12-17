import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { disconnectDatabase, prisma } from '../src/config/database.js';
import { parseAliases, serializeAliases } from '../src/modules/products/products.mapper.js';
import { parseCsvLine } from '../src/modules/reports/csvImporter.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

const MILK_TRACK_INVENTORY = process.env.MILK_TRACK_INVENTORY === 'true';

/**
 * Canonical catalogue entries with multilingual English, Hindi, and Hinglish aliases.
 * Prices are NEVER invented here; they are populated exclusively from data.csv when available,
 * or initialized to 0 paise (unset) while preserving any existing prices in SQLite.
 */
export const CATALOGUE_DEFINITIONS = [
  // 1. Freshly prepared food
  {
    name: 'Aloo Paratha',
    category: 'Freshly Prepared',
    trackInventory: false,
    csvNames: ['Aloo Paratha'],
    aliases: ['आलू पराठा', 'आलू पराठे', 'aloo ka paratha', 'aloo parathe', 'potato paratha'],
  },
  {
    name: 'Pyaz Paratha',
    category: 'Freshly Prepared',
    trackInventory: false,
    csvNames: ['Pyaz Paratha'],
    aliases: ['प्याज पराठा', 'प्याज के पराठे', 'pyaj paratha', 'pyaaz paratha', 'onion paratha'],
  },
  {
    name: 'Simple Maggi',
    category: 'Freshly Prepared',
    trackInventory: false,
    csvNames: ['Simple Maggi'],
    aliases: ['मैगी', 'सादी मैगी', 'प्लेन मैगी', 'maggie', 'plain maggi', 'normal maggi'],
  },
  {
    name: 'Egg Maggi',
    category: 'Freshly Prepared',
    trackInventory: false,
    csvNames: ['Egg Maggi'],
    aliases: ['एग मैगी', 'अंडा मैगी', 'अंडे वाली मैगी', 'anda maggi', 'egg maggie'],
  },
  {
    name: 'Fried Rice',
    category: 'Freshly Prepared',
    trackInventory: false,
    csvNames: ['Fried Rice'],
    aliases: ['फ्राइड राइस', 'फ्राई राइस', 'fry rice'],
  },
  {
    name: 'Chowmein',
    category: 'Freshly Prepared',
    trackInventory: false,
    csvNames: ['Chowmein'],
    aliases: ['चाऊमीन', 'चाउमीन', 'chowmin', 'chowmine', 'chow mein'],
  },
  {
    name: 'Boiled Eggs',
    category: 'Freshly Prepared',
    trackInventory: false,
    csvNames: ['Boiled Eggs'],
    aliases: ['उबला अंडा', 'उबले अंडे', 'boiled egg', 'boiled anda', 'boil egg'],
  },
  {
    name: 'Samosa',
    category: 'Freshly Prepared',
    trackInventory: false,
    csvNames: ['Samosa'],
    aliases: ['समोसा', 'समोसे', 'samose'],
  },
  {
    name: 'Chola Samosa',
    category: 'Freshly Prepared',
    trackInventory: false,
    csvNames: ['Chola Samosa'],
    aliases: ['छोला समोसा', 'छोले समोसे', 'chole samosa', 'chhola samosa'],
  },

  // 2. Packaged snacks
  {
    name: 'Kurkure',
    category: 'Packaged Snacks',
    trackInventory: true,
    csvNames: ['Kurkure'],
    aliases: ['कुरकुरे', 'कुरकुरे का पैकेट', 'kurkura'],
  },
  {
    name: "Lay's Blue",
    category: 'Packaged Snacks',
    trackInventory: true,
    csvNames: ['Lays Blue', "Lay's Blue"],
    aliases: ['नीला लेज', 'ब्लू लेज', 'blue lays', 'blue chips', 'magic masala lays', 'Lays Blue'],
  },
  {
    name: "Lay's Yellow",
    category: 'Packaged Snacks',
    trackInventory: true,
    csvNames: ['Lays Yellow', "Lay's Yellow"],
    aliases: [
      'पीला लेज',
      'येलो लेज',
      'yellow lays',
      'yellow chips',
      'classic salted lays',
      'Lays Yellow',
    ],
  },
  {
    name: 'Uncle Chips',
    category: 'Packaged Snacks',
    trackInventory: true,
    csvNames: ['Uncle Chips'],
    aliases: ['अंकल चिप्स', 'uncle chipps', 'uncle chips packet'],
  },
  {
    name: 'Jim Jam Biscuit',
    category: 'Packaged Snacks',
    trackInventory: true,
    csvNames: ['Jim Jam Biscuit'],
    aliases: ['जिम जैम', 'जिम जैम बिस्कुट', 'jimjam', 'jim jam', 'jimjam biscuit'],
  },

  // 3. Beverages
  {
    name: 'Coca-Cola',
    category: 'Beverages',
    trackInventory: true,
    csvNames: ['Coca-Cola', 'Coke'],
    aliases: ['कोक', 'कोका कोला', 'coke', 'coca cola', 'cocacola'],
  },
  {
    name: 'Thums Up',
    category: 'Beverages',
    trackInventory: true,
    csvNames: ['Thums Up'],
    aliases: ['थम्स अप', 'थंब्स अप', 'thumbs up', 'thumsup'],
  },
  {
    name: 'Sprite',
    category: 'Beverages',
    trackInventory: true,
    csvNames: ['Sprite'],
    aliases: ['स्प्राइट', 'sprit'],
  },
  {
    name: 'Sting',
    category: 'Beverages',
    trackInventory: true,
    csvNames: ['Sting'],
    aliases: ['स्टिंग', 'sting drink', 'sting energy drink'],
  },
  {
    name: 'Appy Fizz',
    category: 'Beverages',
    trackInventory: true,
    csvNames: ['Appy Fizz'],
    aliases: ['फिज', 'ऐपल फिज', 'एपी फिज', 'fizz', 'appy', 'appy fizz'],
  },
  {
    name: 'Milk',
    category: 'Beverages',
    trackInventory: MILK_TRACK_INVENTORY,
    csvNames: ['Milk'],
    aliases: ['दूध', 'मिल्क', 'doodh', 'dudh'],
  },
  {
    name: 'Chai',
    category: 'Beverages',
    trackInventory: false,
    csvNames: ['Chai'],
    aliases: ['चाय', 'chai', 'tea', 'chaay'],
  },
  {
    name: 'Coffee',
    category: 'Beverages',
    trackInventory: false,
    csvNames: ['Coffee'],
    aliases: ['कॉफी', 'काफी', 'coffee'],
  },
  {
    name: 'Water Bottle',
    category: 'Beverages',
    trackInventory: true,
    csvNames: ['Water Bottle'],
    aliases: ['पानी', 'पानी की बोतल', 'water bottle', 'mineral water', 'pani bottle'],
  },

  // 4. Other products
  {
    name: 'Ice Cream',
    category: 'Other',
    trackInventory: true,
    csvNames: ['Ice Cream'],
    aliases: ['आइसक्रीम', 'आइस क्रीम', 'icecream', 'ice cream'],
  },
];

function normalizeKey(value) {
  return String(value || '')
    .trim()
    .toLocaleLowerCase()
    .replace(/['’]/g, '')
    .replace(/\s+/g, ' ');
}

function mergeAliases(existingAliases, incomingAliases) {
  const seen = new Set();
  const merged = [];

  for (const alias of [...existingAliases, ...incomingAliases]) {
    const trimmed = String(alias || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(trimmed);
    }
  }

  return merged;
}

export function readVerifiedCsvPrices(csvPath = path.join(REPO_ROOT, 'data.csv')) {
  const priceByNormalizedItem = new Map();
  if (!fs.existsSync(csvPath)) {
    return priceByNormalizedItem;
  }

  const raw = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length < 2) return priceByNormalizedItem;

  const header = parseCsvLine(lines[0]).map((col) => col.toLowerCase());
  const itemIdx = header.indexOf('item_name');
  const priceIdx = header.indexOf('unit_price_inr');
  if (itemIdx === -1 || priceIdx === -1) return priceByNormalizedItem;

  for (const line of lines.slice(1)) {
    const cols = parseCsvLine(line);
    const itemName = cols[itemIdx]?.trim();
    const rawPrice = cols[priceIdx]?.trim();
    if (!itemName || !rawPrice || !/^\d+(\.\d{1,2})?$/.test(rawPrice)) continue;

    const priceInPaise = Math.round(Number(rawPrice) * 100);
    const key = normalizeKey(itemName);
    if (!priceByNormalizedItem.has(key)) {
      priceByNormalizedItem.set(key, {
        csvName: itemName,
        priceInPaise,
      });
    }
  }

  return priceByNormalizedItem;
}

export async function seedProductCatalogue({
  prismaClient = prisma,
  csvPath = path.join(REPO_ROOT, 'data.csv'),
} = {}) {
  const csvPrices = readVerifiedCsvPrices(csvPath);

  const catalogueItems = [...CATALOGUE_DEFINITIONS];
  const coveredCsvKeys = new Set();
  for (const def of catalogueItems) {
    coveredCsvKeys.add(normalizeKey(def.name));
    for (const csvName of def.csvNames || []) {
      coveredCsvKeys.add(normalizeKey(csvName));
    }
  }

  // Import any additional products present in data.csv (e.g., Bread Omelette)
  for (const [csvKey, csvEntry] of csvPrices.entries()) {
    if (!coveredCsvKeys.has(csvKey)) {
      catalogueItems.push({
        name: csvEntry.csvName,
        category: 'Freshly Prepared',
        trackInventory: false,
        csvNames: [csvEntry.csvName],
        aliases: [],
      });
      coveredCsvKeys.add(csvKey);
    }
  }

  const existingProducts = await prismaClient.product.findMany({
    where: { isActive: true },
    orderBy: { id: 'asc' },
  });

  const existingByKey = new Map();
  for (const prod of existingProducts) {
    existingByKey.set(normalizeKey(prod.name), prod);
  }

  let productsCreated = 0;
  let productsUpdated = 0;
  let aliasesAdded = 0;

  for (const entry of catalogueItems) {
    let csvPrice = null;
    for (const candidateCsvName of [entry.name, ...(entry.csvNames || [])]) {
      const found = csvPrices.get(normalizeKey(candidateCsvName));
      if (found) {
        csvPrice = found.priceInPaise;
        break;
      }
    }

    const existing =
      existingByKey.get(normalizeKey(entry.name)) ||
      (entry.csvNames || [])
        .map((n) => existingByKey.get(normalizeKey(n)))
        .find(Boolean);

    if (existing) {
      const currentAliases = parseAliases(existing.aliases);
      const mergedAliases = mergeAliases(currentAliases, entry.aliases);
      const addedCount = mergedAliases.length - currentAliases.length;

      if (addedCount > 0) {
        await prismaClient.product.update({
          where: { id: existing.id },
          data: {
            aliases: serializeAliases(mergedAliases),
          },
        });
        productsUpdated += 1;
        aliasesAdded += addedCount;
      }
      continue;
    }

    const uniqueAliases = mergeAliases([], entry.aliases);
    await prismaClient.product.create({
      data: {
        name: entry.name,
        category: entry.category,
        aliases: serializeAliases(uniqueAliases),
        priceInPaise: csvPrice ?? 0,
        stockQuantity: 0,
        lowStockThreshold: entry.trackInventory ? 5 : 0,
        trackInventory: entry.trackInventory,
        isActive: true,
      },
    });
    productsCreated += 1;
    aliasesAdded += uniqueAliases.length;
  }

  const totalActiveProducts = await prismaClient.product.count({ where: { isActive: true } });

  return {
    productsCreated,
    productsUpdated,
    aliasesAdded,
    totalActiveProducts,
    csvVerifiedPricesCount: csvPrices.size,
  };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  seedProductCatalogue()
    .then((summary) => {
      console.log('BoloKhata catalogue seed complete:', JSON.stringify(summary));
    })
    .catch((error) => {
      console.error('Catalogue seed failed:', error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await disconnectDatabase();
    });
}
