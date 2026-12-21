/**
 * Category-wise HSN code resolution for Amazon auto-imported products.
 * Resolution priority:
 * 1. User's DictionaryEntry records (type = "CATEGORY_HSN")
 * 2. Existing products in the user's catalog with the same category and a non-empty hsnCode
 * 3. Built-in standard Indian HSN defaults for common Amazon productType / OrderOS categories
 */

export const normalizeCategoryKey = (category) =>
  String(category || "")
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .toUpperCase();

export const DEFAULT_CATEGORY_HSN = new Map(
  Object.entries({
    // Apparel & Clothing
    "SHIRT": "6205",
    "DRESS SHIRT": "6205",
    "BUTTON DOWN SHIRT": "6205",
    "T SHIRT": "6109",
    "TSHIRT": "6109",
    "POLO SHIRT": "6109",
    "PANTS": "6203",
    "TROUSERS": "6203",
    "JEANS": "6203",
    "CHINOS": "6203",
    "CARGO PANTS": "6203",
    "SHORTS": "6203",
    "TRACK PANTS": "6203",
    "DRESS": "6204",
    "KURTA": "6204",
    "KURTI": "6204",
    "TUNIC": "6204",
    "SALWAR SUIT": "6204",
    "LEHENGA": "6204",
    "SKIRT": "6204",
    "GOWN": "6204",
    "ETHNIC WEAR": "6204",
    "WESTERN WEAR": "6204",
    "DRESS MATERIALS": "6204",
    "CLOTHING": "6204",
    "BLOUSE": "6206",
    "TOP": "6206",
    "SHIRT BLOUSE": "6206",
    "SAREE": "5407",
    "SARI": "5407",
    "DUPATTA": "6214",
    "STOLE": "6214",
    "SCARF": "6214",
    "SHAWL": "6214",
    "JACKET": "6201",
    "COAT": "6201",
    "BLAZER": "6201",
    "OVERCOAT": "6201",
    "SWEATER": "6110",
    "CARDIGAN": "6110",
    "PULLOVER": "6110",
    "SWEATSHIRT": "6110",
    "HOODIE": "6110",
    "ACTIVEWEAR": "6112",
    "SPORTSWEAR": "6112",
    "LOUNGEWEAR": "6112",
    "NIGHTWEAR": "6112",
    "PAJAMAS": "6112",
    "INNERWEAR": "6107",
    "UNDERWEAR": "6107",
    "BRIEF": "6107",
    "BOXER": "6107",
    "BRA": "6212",
    "LINGERIE": "6212",
    "SOCKS": "6115",
    "HOSIERY": "6115",

    // Footwear
    "FOOTWEAR": "6404",
    "SHOES": "6404",
    "SNEAKERS": "6404",
    "SANDAL": "6404",
    "SANDALS": "6404",
    "SLIPPERS": "6404",
    "BOOTS": "6404",
    "LOAFERS": "6404",

    // Bags, Luggage & Belts
    "BAG": "4202",
    "BAGS": "4202",
    "HANDBAG": "4202",
    "BACKPACK": "4202",
    "WALLET": "4202",
    "LUGGAGE": "4202",
    "SUITCASE": "4202",
    "TRAVEL ACCESSORIES": "4202",
    "DUFFEL BAG": "4202",
    "BELT": "4203",

    // Jewellery, Watches & Accessories
    "WATCH": "9102",
    "WATCHES": "9102",
    "WRIST WATCH": "9102",
    "JEWELLERY": "7117",
    "JEWELRY": "7117",
    "EARRING": "7117",
    "NECKLACE": "7117",
    "BRACELET": "7117",
    "RING": "7117",
    "SUNGLASSES": "9004",
    "EYEWEAR": "9004",
    "CAP": "6505",
    "HAT": "6505",
    "HEADWEAR": "6505",

    // Home, Kitchen & Furnishing
    "BEDSHEET": "6302",
    "TOWEL": "6302",
    "CURTAIN": "6302",
    "PILLOWCASE": "6302",
    "HOME FURNISHING": "6302",
    "BLANKET": "6301",
    "FURNITURE": "9403",
    "KITCHEN": "7323",
    "KITCHEN DINING": "7323",
    "COOKWARE": "7323",
    "HOME DECOR": "3926",

    // Beauty, Personal Care, Toys, Sports, Electronics
    "BEAUTY": "3304",
    "COSMETICS": "3304",
    "MAKEUP": "3304",
    "SKINCARE": "3304",
    "PERSONAL CARE": "3305",
    "SHAMPOO": "3305",
    "HAIR CARE": "3305",
    "TOYS": "9503",
    "GAMES": "9503",
    "SPORTS": "9506",
    "FITNESS": "9506",
    "BOOKS": "4901",
    "STATIONERY": "4820",
    "OFFICE SUPPLIES": "4820",
    "PET SUPPLIES": "4201",
    "MOBILES": "8517",
    "MOBILE PHONE": "8517",
    "COMPUTERS": "8471",
    "LAPTOP": "8471",
    "CAMERAS": "8525",
    "HEADPHONES": "8518",
    "EARPHONES": "8518",
    "SPEAKER": "8518",
    "APPLIANCES": "8516",
    "ELECTRONICS": "8543",
  })
);

/**
 * Builds a normalized category -> hsnCode lookup map.
 * Custom dictionary entries take highest precedence, then existing catalog products,
 * then built-in defaults.
 */
export function buildCategoryHsnLookup({ dictionaryEntries = [], existingProducts = [] } = {}) {
  const lookup = new Map(DEFAULT_CATEGORY_HSN);

  const seenProductCategories = new Set();
  for (const product of existingProducts) {
    const key = normalizeCategoryKey(product?.category);
    const hsn = String(product?.hsnCode || "").trim();
    if (key && hsn && !seenProductCategories.has(key)) {
      seenProductCategories.add(key);
      lookup.set(key, hsn);
    }
  }

  for (const entry of dictionaryEntries) {
    const key = normalizeCategoryKey(entry?.key1);
    const hsn = String(entry?.value1 || "").trim();
    if (key && hsn) {
      lookup.set(key, hsn);
    }
  }

  return lookup;
}

/**
 * Resolves an HSN code for a given category using the provided lookup map.
 */
export function resolveCategoryHsn(category, lookup = DEFAULT_CATEGORY_HSN) {
  const key = normalizeCategoryKey(category);
  if (!key || key === "UNCATEGORIZED" || key === "AMAZON MARKETPLACE") return null;
  return lookup.get(key) || null;
}

/**
 * Loads user-specific category-to-HSN mappings from DictionaryEntry and existing Products.
 * Gracefully handles partial/mock DB objects in unit tests.
 */
export async function loadCategoryHsnLookup(db, userId, categories = []) {
  const normalizedTargets = [...new Set(categories.map((c) => normalizeCategoryKey(c)).filter(Boolean))];

  const dictionaryEntries =
    typeof db?.dictionaryEntry?.findMany === "function"
      ? await db.dictionaryEntry.findMany({
          where: { userId, type: "CATEGORY_HSN" },
          select: { key1: true, value1: true },
        })
      : [];

  let existingProducts = [];
  if (typeof db?.product?.findMany === "function" && normalizedTargets.length > 0) {
    existingProducts = await db.product.findMany({
      where: {
        userId,
        hsnCode: { not: null },
      },
      select: { category: true, hsnCode: true },
      orderBy: { updatedAt: "desc" },
      take: 500,
    });
  }

  return buildCategoryHsnLookup({ dictionaryEntries, existingProducts });
}
