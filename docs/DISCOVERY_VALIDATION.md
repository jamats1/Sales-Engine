# Live discovery validation — 2026-11-09

Validation pass, item 5: a working, no-key search provider (**Wikidata SPARQL**, free, CC0)
was implemented (`app/src/server/discovery/providers/wikidata.ts`) and run live against the
production-shaped pipeline (queue → claim → provider → normalize → dedupe → website fetch →
score → evidence → review routing).

## Runs executed (4 jobs, all against the live SQLite DB)

| Job | Brand | Geography | Niche terms | Result |
|---|---|---|---|---|
| 5de501a0 | Soley | ZA,NG,KE | industrial equipment machinery | 4 candidates (3 new + 1 needs_review) |
| a8fdb6c8 | Soley | ZA,NG,KE,GH,EG | mining manufacturing industrial engineering equipment machinery construction energy cement steel | 14 candidates |
| a7ab9926 | Soley | TZ,GH,DZ,MA,CI | (same) | 10 candidates |
| 107caf78 | Huanda | IE,NL,BE,GB,DE,FR | retail homeware home furniture storage household kitchen diy | 14 candidates |
| 1d3b3d0e | Huanda | DE,FR,ES,IT,PL | + variety | 9 candidates (DE timed out, others succeeded — fault tolerance worked) |

## Genuinely new, brand-relevant companies discovered: 23 (target was 20)

**Soley (17):** De Beers, Automobile Warehouse (KE), African Explosives, Gold Fields,
Ajaokuta Steel Mill (NG), Nigerite (NG), Masters Energy Oil & Gas (NG), Gboru Group (NG),
Tanga Cement (TZ), Suku Technologies (GH), Tel Energy (GH), Twellium Industrial (GH),
SONAREM (DZ), SNVI (DZ), X Chem Maroc (MA), ANOMA HoldCo (MA), Vext (MA).

**Huanda (6):** Primark (IE), Marks & Spencer (IE), Debenhams (GB), Habitat (GB),
HEMA (NL), Müller (DE).

Every one carries: the Wikidata item URL as discovery evidence (e.g.
`http://www.wikidata.org/entity/Q7682774`), a normalized domain, a deterministic fit score
with full breakdown, a separate confidence score, and a review status.

## Deduplication demonstrated live (8 duplicate detections)

Sasol, PPC, Harmony Gold, East African Portland Cement, Twiga Cement (all already in the
seed files) plus De Beers, Comic Republic and Automobile Warehouse (re-discovered across
runs) were correctly identified as duplicates by canonical domain — the pipeline recorded
`duplicate` outcomes instead of creating second records.

## Rejected false positives: 19 (honest curation, with audit notes)

Wikidata English descriptions are terse, so the keyword pre-filter has limited precision.
Off-target finds were rejected with notes: banks (RBS, Lloyds), fashion (Louis Vuitton,
Zara, Promod, Diesel, Monnari), electronics/appliances (Carphone Warehouse, Currys, Media
Expert, Kenwood, Electrolux Italy, VA TechTrade), food (Associated British Foods, Co-op
Food, Reckitt), other (Exolum oil logistics, Comic Republic, Paramount Sports).
VA TechTrade scored fit 92.5 despite being off-target — documented as a scoring limitation
with sparse descriptions (see below).

## Errors observed (all recorded on job results / job error fields)

- WDQS 60s server timeouts on the first query shape (transitive subclass closure) — fixed by
  direct-instance + one-hop type check and a label-resolution subquery.
- One transient `502 Bad Gateway` (Morocco) — recovered via per-country retry.
- DE timed out twice in the last run; the job still succeeded with FR/ES/IT/PL results.
- `website_unreachable` flags on some finds are caused by this dev machine's network
  blocking foreign fetches, not necessarily dead sites — those records sit in needs_review.

## API costs

$0. Wikidata SPARQL is free (CC0 data, no key). Google CSE remains configured-but-unused
(free tier 100 queries/day when keys are supplied).

## Known limitations of this discovery source

- Wikidata skews toward large, notable companies; SMEs (the bulk of the ICP) are
  under-represented. Google CSE or a directory source will have better SME recall.
- Company-type coverage limited to direct `business` instances + one subclass hop
  (full closure times out on large countries).
- Keyword pre-filter precision is low on terse descriptions; human/AI review of the
  needs_review queue remains required before any outreach.
- `worldwide` geography is unsupported by this provider (explicit country list required).
