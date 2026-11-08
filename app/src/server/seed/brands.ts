import type { Repository, ScoringConfig, TargetConfig } from "@/server/db/types";

/**
 * Canonical brand definitions (PRD §2). Seeded into both drivers.
 * Geography is configuration — ISO country lists, not hard-coded filters.
 */

const DEFAULT_WEIGHTS: ScoringConfig["weights"] = {
  industry: 30,
  buyerRole: 25,
  sourcing: 20,
  signal: 15,
  geography: 10,
};

export const SOLEY_TARGET: TargetConfig = {
  positioning: "China industrial sourcing, OEM/ODM, QC, logistics",
  geography: "Africa first; globally configurable",
  defaultCountries: ["ZA", "NG", "KE", "GH", "TZ", "EG", "DZ", "MA", "ET", "ZM", "UG", "RW", "SN", "CI", "MU", "BW", "NA", "MZ", "AO", "CD"],
  industries: [
    "engineering", "manufacturing", "mining", "utilities", "energy", "construction",
    "laboratory", "testing equipment", "industrial equipment", "agriculture machinery",
    "hospital", "medical equipment", "water treatment", "oil and gas", "telecom infrastructure",
  ],
  buyerTypes: [
    "industrial end user", "technical distributor", "procurement organization",
    "manufacturer", "utility", "mine", "hospital", "engineering lab", "EPC contractor",
  ],
  industryKeywords: [
    "industrial", "engineering", "manufacturing", "factory", "mining", "mine", "utility",
    "power", "energy", "laboratory", "lab", "testing", "equipment", "machinery", "machine",
    "instrument", "automation", "fabrication", "steel", "cement", "processing", "plant",
    "hospital", "medical", "water", "borehole", "generator", "solar", "electrical",
  ],
  buyerKeywords: [
    "distributor", "procurement", "sourcing", "import", "importer", "supply", "supplies",
    "manufacturer", "contractor", "epc", "projects", " tenders", "oem", "end user",
    "engineering services", "technical", "wholesale industrial",
  ],
  signalKeywords: [
    "looking for suppliers", "sourcing from china", "import from china", "tender",
    "request for quotation", "rfq", "expansion", "new plant", "procurement notice",
    "distributor wanted", "seeking distributors", "partnership",
  ],
  negativeKeywords: [
    "bank", "banking", "insurance", "fashion", "apparel", "clothing", "media",
    "publishing", "software", "saas", "marketing agency", "real estate",
    "cosmetics", "comics", "gaming", "sports retail", "consulting firm",
  ],
};

export const HUANDA_TARGET: TargetConfig = {
  positioning: "Home organization, no-drill storage, homeware, wholesale and private label",
  geography: "UK, Ireland, Europe; globally configurable",
  defaultCountries: ["GB", "IE", "DE", "FR", "NL", "BE", "ES", "IT", "SE", "DK", "NO", "FI", "AT", "PL", "PT", "CZ"],
  industries: [
    "homeware", "home organisation", "home organization", "storage", "kitchenware",
    "household goods", "home retail", "garden", "furniture", "diy", "variety retail",
    "discount retail", "e-commerce home", "marketplace seller",
  ],
  buyerTypes: [
    "retail chain", "homeware distributor", "e-commerce seller", "importer",
    "private label brand", "wholesaler", "hospitality buyer", "marketplace seller",
  ],
  industryKeywords: [
    "homeware", "home", "storage", "organisation", "organization", "kitchen", "bathroom",
    "household", "retail", "shop", "store", "garden", "furniture", "decor", "décor",
    "living", "interior", "diy", "discount", "variety", "lifestyle",
  ],
  buyerKeywords: [
    "retailer", "retail chain", "distributor", "wholesale", "wholesaler", "importer",
    "e-commerce", "ecommerce", "online store", "marketplace", "amazon seller",
    "private label", "own brand", "sourcing", "buyer", "hospitality", "hotel supplies",
  ],
  signalKeywords: [
    "own brand", "private label", "sourcing", "new range", "category expansion",
    "supplier wanted", "wholesale enquiry", "trade account", "bulk", "import",
  ],
  negativeKeywords: [
    "bank", "banking", "insurance", "fashion", "apparel", "clothing",
    "electronics", "appliance manufacturer", "grocery", "supermarket food",
    "software", "saas", "telecom", "pharmaceutical", "oil", "fuel",
    "logistics", "automotive", "jewelry", "jewellery", "cosmetics",
  ],
};

export async function seedBrands(repo: Repository): Promise<{ soleyId: string; huandaId: string }> {
  const soleyId = await repo.upsertBrand({
    slug: "soley-b2b",
    name: "Soley B2B",
    domain: "soleyb2b.com",
    active: true,
    targetConfig: SOLEY_TARGET,
    scoringConfig: { weights: DEFAULT_WEIGHTS },
  });
  const huandaId = await repo.upsertBrand({
    slug: "huanda-shop",
    name: "Huanda Shop",
    domain: "huanda.shop",
    active: true,
    targetConfig: HUANDA_TARGET,
    scoringConfig: { weights: DEFAULT_WEIGHTS },
  });
  return { soleyId, huandaId };
}
