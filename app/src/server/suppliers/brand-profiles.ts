/**
 * Brand Relevance Profiles for supplier registration (Phase F Block 2).
 *
 * One opportunity may be relevant to both brands, one brand, or neither.
 * Profiles are keyword-based and deliberately conservative — the same
 * matching discipline as the Phase E tender relevance engine:
 * generic procurement words never produce relevance on their own.
 *
 * `entityCountries` lists the ISO codes where the brand has a qualifying
 * local legal entity (subsidiary / registered branch). It drives the
 * eligibility engine's local-incorporation rule. It is CONFIGURATION, empty
 * by default: the engine treats "no configured entity" as "no qualifying
 * entity" and reports that honestly instead of assuming one exists.
 */

export interface RegistrationBrandProfile {
  brandSlug: string;
  /** Category label → strong product keywords (word-boundary matched). */
  categories: Record<string, string[]>;
  /** Words that raise confidence but never match alone. */
  modifiers: string[];
  /** ISO codes where the brand has a qualifying local legal entity. */
  entityCountries: string[];
}

export const SOLEY_REGISTRATION_PROFILE: RegistrationBrandProfile = {
  brandSlug: "soley-b2b",
  categories: {
    "construction materials": [
      "cement", "concrete", "bricks", "aggregate", "reinforcement steel", "rebar",
      "roofing", "tiles", "plumbing", "sanitary ware", "pipes", "fencing",
      "galvanized", "building materials", "construction materials",
    ],
    "industrial machinery": [
      "industrial machinery", "machinery", "machine tools", "lathe", "milling machine",
      "production line", "packaging machine", "extruder", "compressor", "generator",
      "generators", "conveyor", "boiler", "forklift", "crane", "pump", "pumps",
      "valve", "valves", "welding",
    ],
    "agricultural equipment": [
      "agricultural equipment", "agricultural machinery", "tractor", "harvester",
      "irrigation", "plough", "planter", "greenhouse", "sprayer", "farm equipment",
    ],
    "solar equipment": [
      "solar", "photovoltaic", "pv panels", "inverter", "battery", "batteries",
      "transformer", "switchgear", "electrification", "street lighting", "streetlight",
    ],
    "automotive parts": [
      "automotive parts", "auto parts", "vehicle parts", "spare parts",
      "tyres", "tires", "brake", "suspension", "engine components",
    ],
    "infrastructure supplies": [
      "infrastructure", "road construction", "bridge", "dam", "railway",
      "civil works", "bulk earthworks", "water supply", "pipeline", "reservoir",
      "telecom infrastructure",
    ],
    "building products": [
      "building products", "doors", "windows", "aluminium profiles",
      "aluminum profiles", "glass", "insulation", "paint", "coatings",
      "hardware", "fasteners", "scaffolding", "formwork",
    ],
    "general wholesale procurement": [
      "industrial supplies", "engineering supplies", "consumables",
      "mro", "tools", "ppe", "safety equipment", "laboratory equipment",
    ],
  },
  modifiers: [
    "supplier registration", "vendor registration", "supplier database",
    "approved supplier", "pre-qualification", "prequalification", "framework",
    "procurement",
  ],
  entityCountries: [],
};

export const HUANDA_REGISTRATION_PROFILE: RegistrationBrandProfile = {
  brandSlug: "huanda-shop",
  categories: {
    "furniture": [
      "furniture", "chairs", "tables", "desks", "wardrobe", "bunk beds",
      "mattresses", "sofa", "seating",
    ],
    "homeware": [
      "homeware", "household goods", "household items", "crockery", "cutlery",
      "bedding", "linen", "towels", "curtains", "kitchenware", "cookware",
      "tableware", "glassware",
    ],
    "storage": [
      "storage", "storage containers", "bins", "crates", "racking", "shelving",
      "shelving systems", "organizers", "organisers",
    ],
    "hospitality supplies": [
      "hotel", "hospitality", "catering equipment", "canteen",
      "restaurant equipment", "guest house", "lodge",
    ],
    "office furniture": [
      "office furniture", "office chairs", "office desks", "workstations",
      "filing cabinets", "office storage",
    ],
    "commercial interiors": [
      "commercial interiors", "shop fittings", "retail fixtures",
      "display stands", "fit-out", "fitout", "interior fit", "joinery",
    ],
    "household products": [
      "household products", "cleaning materials", "detergents", "toiletries",
      "home accessories", "household consumables",
    ],
  },
  modifiers: [
    "supplier registration", "vendor registration", "supplier database",
    "approved supplier", "trade account", "framework", "bulk",
  ],
  entityCountries: [],
};

const PROFILES: Record<string, RegistrationBrandProfile> = {
  "soley-b2b": SOLEY_REGISTRATION_PROFILE,
  "huanda-shop": HUANDA_REGISTRATION_PROFILE,
};

/** Profile for a brand slug; null for unknown brands (never guess relevance). */
export function getRegistrationProfile(brandSlug: string): RegistrationBrandProfile | null {
  return PROFILES[brandSlug] ?? null;
}

export function listRegistrationProfiles(): RegistrationBrandProfile[] {
  return Object.values(PROFILES);
}
