/**
 * Configurable tender → brand relevance matching (Phase E1).
 *
 * Each brand has a profile of category groups, each with strong keywords
 * (product nouns) and weak modifiers. A tender is matched on word-boundary
 * hits against title + description + portal category. Scoring is
 * deliberately conservative:
 *
 *  - high   → strong keyword in the TITLE (the buyer is asking for our product)
 *  - medium → strong keyword in description/category
 *  - low    → reserved for a genuinely weaker-but-real topical signal, not
 *             currently produced by this matcher (modifier words like
 *             "supply", "framework" never decide relevance alone, however
 *             many appear - generic procurement boilerplate, not a signal)
 *  - null   → no match: NOT relevant, never surfaced as an opportunity
 *
 * "Do not assume every tender is relevant simply because a keyword appears":
 * generic procurement words (supply, delivery, services) are never enough
 * on their own.
 */

export interface TenderKeywordProfile {
  /** Category label → strong product keywords (word-boundary matched). */
  categories: Record<string, string[]>;
  /** Words that raise confidence but never match alone. */
  modifiers: string[];
}

export const SOLEY_TENDER_PROFILE: TenderKeywordProfile = {
  categories: {
    "construction materials": [
      "cement", "concrete", "bricks", "paving bricks", "stock bricks", "kerbs",
      "aggregate", "sand", "reinforcement steel", "rebar", "roofing", "tiles",
      "plumbing", "sanitary ware", "pipes", "fencing", "galvanized",
    ],
    "industrial equipment": [
      "pump", "pumps", "valve", "valves", "compressor", "generator", "generators",
      "conveyor", "boiler", "forklift", "crane", "welding",
    ],
    "mining supplies": [
      "mining", "mine", "drilling", "explosives", "laboratory consumables",
      "assay", "crusher", "screening", "ppe",
    ],
    "solar and electrical": [
      "solar", "photovoltaic", "pv panels", "inverter", "battery", "batteries",
      "transformer", "cabling", "switchgear", "electrification", "streetlight",
      "street lighting", "ups",
    ],
    "agricultural machinery": [
      "tractor", "harvester", "irrigation", "plough", "planter", "agricultural machinery",
      "greenhouse", "sprayer",
    ],
    "water treatment": [
      "water treatment", "borehole", "water works", "wastewater", "sewage",
      "desalination", "water supply", "reservoir", "pipeline",
    ],
    "manufacturing equipment": [
      "machinery", "machine tools", "lathe", "milling machine", "production line",
      "packaging machine", "extruder",
    ],
    "infrastructure": [
      "road construction", "bridge", "dam", "railway", "housing project",
      "infrastructure", "civil works", "bulk earthworks",
    ],
    "mechanical and engineering": [
      "engineering supplies", "mechanical", "hydraulic", "pneumatic",
      "bearings", "gearbox", "motor", "steel fabrication",
    ],
  },
  modifiers: [
    "supply and delivery", "supply, delivery", "installation", "commissioning",
    "maintenance", "procurement", "framework",
  ],
};

export const HUANDA_TENDER_PROFILE: TenderKeywordProfile = {
  categories: {
    "homeware": [
      "homeware", "household goods", "household items", "crockery", "cutlery",
      "bedding", "linen", "towels", "curtains",
    ],
    "furniture": [
      "furniture", "chairs", "tables", "desks", "shelving", "wardrobe",
      "office furniture", "school furniture", "bunk beds", "mattresses",
    ],
    "storage products": [
      "storage", "storage containers", "bins", "crates", "pallets", "racking",
    ],
    "household accessories": [
      "kitchenware", "cookware", "utensils", "tableware", "glassware",
      "cleaning materials", "detergents",
    ],
    "retail fixtures": [
      "shop fittings", "retail fixtures", "display stands", "shelving systems",
      "mannequins", "trolleys", "baskets",
    ],
    "hospitality supplies": [
      "hotel", "hospitality", "catering equipment", "canteen", "restaurant equipment",
      "guest house", "lodge",
    ],
    "kitchenware": [
      "pots", "pans", "kettles", "plates", "cups", "bowls", "knives",
      "gas stove", "cooker",
    ],
    "private-label products": [
      "private label", "own brand", "white label", "branded goods",
    ],
    "wholesale distribution": [
      "wholesale", "bulk supply", "distribution of goods", "consumables",
      "groceries", "toiletries",
    ],
  },
  modifiers: [
    "supply and delivery", "supply, delivery", "bulk", "period", "framework",
    "as and when required",
  ],
};

export interface TenderMatch {
  matchedCategories: string[];
  matchedKeywords: string[];
  relevance: "low" | "medium" | "high" | null;
  explanation: string | null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Word-boundary, case-insensitive phrase matcher. */
function matches(text: string, phrase: string): boolean {
  const re = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, "i");
  return re.test(text);
}

export function matchTender(
  input: { title: string; description: string | null; category: string | null },
  profile: TenderKeywordProfile,
): TenderMatch {
  const title = input.title.toLowerCase();
  const body = `${input.description ?? ""} ${input.category ?? ""}`.toLowerCase();
  const matchedCategories: string[] = [];
  const matchedKeywords: string[] = [];
  let titleHits = 0;
  let bodyHits = 0;

  for (const [label, keywords] of Object.entries(profile.categories)) {
    for (const kw of keywords) {
      const inTitle = matches(title, kw);
      const inBody = !inTitle && matches(body, kw);
      if (inTitle) titleHits++;
      if (inBody) bodyHits++;
      if (inTitle || inBody) {
        if (!matchedCategories.includes(label)) matchedCategories.push(label);
        matchedKeywords.push(inTitle ? `${kw} (title)` : kw);
      }
    }
  }

  const modifierHits = profile.modifiers.filter((m) => matches(title, m) || matches(body, m));

  // NOTE: matchedCategories.length > 0 is only ever true when titleHits or
  // bodyHits is already > 0 (that's the only place categories get pushed,
  // right above) - so a branch here checking matchedCategories again would
  // be unreachable, and a branch checking modifierHits alone (removed)
  // violates TenderKeywordProfile's own contract that modifiers "never
  // match alone". Confirmed on real data: that removed branch produced
  // "low" relevance for tenders with ZERO topical match whenever 2+ generic
  // procurement-boilerplate phrases ("supply and delivery", "period",
  // "framework") happened to appear - true of nearly any public tender
  // regardless of subject, so it was pure noise, not a real weak signal.
  let relevance: TenderMatch["relevance"] = null;
  if (titleHits > 0) relevance = "high";
  else if (bodyHits > 0) relevance = "medium";

  if (relevance === null) {
    return { matchedCategories: [], matchedKeywords: [], relevance: null, explanation: null };
  }
  const explanation =
    `Matched ${matchedCategories.join(", ") || "no category"} via ` +
    `${matchedKeywords.slice(0, 6).join(", ")}${matchedKeywords.length > 6 ? "…" : ""}` +
    (modifierHits.length ? `; modifiers: ${modifierHits.slice(0, 3).join(", ")}` : "");
  return { matchedCategories, matchedKeywords, relevance, explanation };
}
