/**
 * The 12 real product categories extracted from Soley's 3 actual PDF
 * catalogs (read directly, page by page — not inferred from filenames).
 * Deliberately category-level, not per-SKU: the brief asks for
 * category-to-company matching, and a per-SKU table would just be noise
 * for that purpose. `matchKeywords` drives the deterministic matcher in
 * `./engine.ts` and is kept separate from the human-facing `industries`
 * list so the matcher can use product-type synonyms (e.g. "reactor",
 * "CMM") without cluttering what gets shown to a reviewer.
 */
export interface ProductSeed {
  catalogName: "Htlab" | "ALZX" | "CMM";
  category: string;
  description: string;
  industries: string[];
  sourceUrl: string;
  matchKeywords: string[];
}

const HTLAB_URL = "https://soleyb2b.com/downloads/Htlab_Small_Pilot_Reactor_Catalog.pdf";
const ALZX_URL = "https://soleyb2b.com/downloads/ALZX_General_Laboratory_Instruments_Catalog.pdf";
const CMM_URL = "https://soleyb2b.com/downloads/CMM_Measuring_Machines_Catalog.pdf";

export const PRODUCT_SEED: ProductSeed[] = [
  {
    catalogName: "Htlab",
    category: "Standard & Lifting Laboratory Reactors",
    description:
      "Bench-top and lifting-type high-pressure reactors (HT/ZN series), 10mL-1000mL, magnetic or mechanical stirring, up to 300°C / 10MPa, LCD or touch-screen control.",
    industries: ["petroleum", "chemical manufacturing", "pharmaceutical", "materials research", "metallurgy", "universities", "research institutes"],
    sourceUrl: HTLAB_URL,
    matchKeywords: ["reactor", "catalytic", "polymerization", "hydrogenation", "supercritical", "petroleum", "chemical plant", "pharmaceutical", "metallurgy", "materials research", "university", "research institute", "laboratory"],
  },
  {
    catalogName: "Htlab",
    category: "Special-Purpose & Parallel Reactors",
    description:
      "Electrochemical, side-view-window, ultrasonic and photochemical reactors; multi-channel parallel reactors and 6/12-position parallel synthesizers for high-throughput screening.",
    industries: ["chemistry R&D", "nanomaterials", "pharmaceutical research", "universities"],
    sourceUrl: HTLAB_URL,
    matchKeywords: ["electrochemical", "photochemical", "ultrasonic", "parallel synthesis", "high-throughput", "nanomaterial", "catalysis research", "university", "research institute"],
  },
  {
    catalogName: "Htlab",
    category: "Hydrothermal Synthesis Reactors",
    description:
      "PTFE/PPL-lined sealed digestion vessels for sample pretreatment ahead of AAS/ICP/ICP-MS analysis, and small-scale hydrothermal synthesis.",
    industries: ["analytical testing labs", "mining assay labs", "environmental testing", "universities"],
    sourceUrl: HTLAB_URL,
    matchKeywords: ["hydrothermal", "digestion", "sample pretreatment", "icp", "atomic absorption", "assay lab", "mining", "mineral testing", "environmental testing", "water testing"],
  },
  {
    catalogName: "Htlab",
    category: "Pilot-Scale & Production Reactors / Custom Systems",
    description:
      "Larger pilot and production-grade pressure vessels, continuous-flow reaction units, and custom complete-set reaction systems for scale-up beyond the bench.",
    industries: ["chemical manufacturing", "pharmaceutical manufacturing", "energy", "environmental protection"],
    sourceUrl: HTLAB_URL,
    matchKeywords: ["pilot plant", "production reactor", "continuous flow", "chemical manufacturer", "pharmaceutical manufacturing", "scale-up", "process engineering"],
  },
  {
    catalogName: "ALZX",
    category: "Temperature & Fluid Control Instruments",
    description:
      "Constant-flow pumps, high/low-temperature circulators, vacuum ovens, incubators, dry baths, vacuum pumps and rotary evaporators for general lab use.",
    industries: ["universities", "pharmaceutical", "biomedicine", "general R&D"],
    sourceUrl: ALZX_URL,
    matchKeywords: ["circulator", "oven", "incubator", "vacuum pump", "rotary evaporator", "temperature control", "university", "biomedicine", "pharmaceutical", "laboratory equipment"],
  },
  {
    catalogName: "ALZX",
    category: "Mixing, Grinding & Sample Preparation Instruments",
    description:
      "Magnetic/overhead stirrers, shakers, homogenizers, ultrasonic cell disruptors, tissue and knife-mill grinders, centrifuges and vortex mixers.",
    industries: ["biomedical research", "agriculture testing", "food testing", "universities"],
    sourceUrl: ALZX_URL,
    matchKeywords: ["centrifuge", "homogenizer", "grinder", "stirrer", "shaker", "sample preparation", "food testing", "agriculture testing", "biomedical"],
  },
  {
    catalogName: "ALZX",
    category: "General Lab Glassware & Water/Quality Analysis Instruments",
    description:
      "Glass reactors (double-layer/lifting), electrochemical water-quality analyzers, bottle-top dispensers, precision pipettes and sterilizers.",
    industries: ["water testing", "environmental testing", "food testing", "quality control labs", "universities"],
    sourceUrl: ALZX_URL,
    matchKeywords: ["water quality", "water testing", "glassware", "pipette", "sterilizer", "quality control laboratory", "environmental testing", "food testing"],
  },
  {
    catalogName: "CMM",
    category: "Coordinate & Video Measuring Machines",
    description:
      "Coordinate measuring machines (CMM) and automatic video/flash measuring machines (CHT/VX series) for precise dimensional inspection of manufactured parts.",
    industries: ["automotive manufacturing", "aerospace manufacturing", "mold & injection molding", "precision machining"],
    sourceUrl: CMM_URL,
    matchKeywords: ["coordinate measuring machine", "cmm", "video measuring", "dimensional inspection", "automotive parts", "aerospace manufacturing", "mold", "injection molding", "precision machining", "quality control"],
  },
  {
    catalogName: "CMM",
    category: "Laser Trackers & Interferometers",
    description:
      "Laser trackers and laser interferometers for large-scale assembly measurement and CNC machine-tool calibration, plus rotary axis calibrators and wireless ballbars.",
    industries: ["aerospace & shipbuilding assembly", "automotive OEM", "CNC machine-tool calibration labs"],
    sourceUrl: CMM_URL,
    matchKeywords: ["laser tracker", "laser interferometer", "cnc calibration", "machine tool calibration", "aerospace assembly", "shipbuilding", "automotive oem", "ballbar"],
  },
  {
    catalogName: "CMM",
    category: "Surface & Dimensional Profilometers",
    description:
      "Stylus and optical surface profilometers, nano-profilers and machine-tool probes for measuring surface roughness, profile and geometric tolerances.",
    industries: ["automotive parts manufacturing", "3C electronics manufacturing", "semiconductor manufacturing", "precision machining QC"],
    sourceUrl: CMM_URL,
    matchKeywords: ["profilometer", "surface roughness", "machine tool probe", "electronics manufacturing", "semiconductor", "precision machining", "quality control"],
  },
  {
    catalogName: "CMM",
    category: "Dimensional Calibrators & Length/Thread Standards",
    description:
      "Universal length and thread measuring machines and automated dial indicator testing machines used to calibrate gauges and measuring tools.",
    industries: ["metrology & calibration labs", "manufacturing QA departments"],
    sourceUrl: CMM_URL,
    matchKeywords: ["calibration laboratory", "metrology", "gauge calibration", "length measuring machine", "thread measuring", "quality assurance", "dial indicator"],
  },
  {
    catalogName: "CMM",
    category: "Semiconductor Wafer Inspection Systems",
    description:
      "Unpatterned and patterned wafer 3D inspection systems, confocal microscopes and scanning electron microscopes for semiconductor fab and packaging QC.",
    industries: ["semiconductor fabrication", "semiconductor packaging"],
    sourceUrl: CMM_URL,
    matchKeywords: ["wafer inspection", "semiconductor fab", "semiconductor packaging", "scanning electron microscope", "confocal microscope"],
  },
];
