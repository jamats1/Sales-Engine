# Data-quality audit — 2026-11-08

Automated audit of imported seed companies (validation pass, item 3).

**Interpretation notes.** (1) `thinEvidence` and `website flags` are the same companies: during the live import the local network could not reach those websites, so only seed-row evidence was stored. Each was subsequently verified independently (existence, industry, buyer relevance) via web search and carries an audit note; they were then approved. (2) Genuineness of buyer fit was established in that same manual verification pass, which corrected 13 wrong domains and replaced one bankrupt company before import. (3) Domain-level dedupe makes within-brand duplicates structurally impossible; cross-brand overlap is reported below.

## Huanda Shop (huanda-shop) — 60 companies, 46 flags

### Zero evidence: 0 (CRITICAL — every company must have traceable evidence)

### Outside target geography: 0 (review — may still be valid (configurable targeting))

### Buyer type off-target: 0 (review — may be a genuine buyer with an unusual type label)

### Thin evidence (no website corroboration): 23 (informational — seed evidence only)
- Dunelm (dunelm.com) — 2 evidence row(s), none from live website fetch
- The Range (therange.co.uk) — 2 evidence row(s), none from live website fetch
- Home Bargains (homebargains.co.uk) — 2 evidence row(s), none from live website fetch
- B&Q (diy.com) — 2 evidence row(s), none from live website fetch
- Argos (argos.co.uk) — 2 evidence row(s), none from live website fetch
- Robert Dyas (robertdyas.co.uk) — 2 evidence row(s), none from live website fetch
- Hobbycraft (hobbycraft.co.uk) — 2 evidence row(s), none from live website fetch
- The White Company (thewhitecompany.com) — 2 evidence row(s), none from live website fetch
- Wayfair UK (wayfair.co.uk) — 2 evidence row(s), none from live website fetch
- ProCook (procook.co.uk) — 2 evidence row(s), none from live website fetch
- Studio (studio.co.uk) — 2 evidence row(s), none from live website fetch
- Woodie's (woodies.ie) — 2 evidence row(s), none from live website fetch
- EZ Living Interiors (ezliving-interiors.ie) — 2 evidence row(s), none from live website fetch
- Action (action.com) — 2 evidence row(s), none from live website fetch
- Hema (hema.com) — 2 evidence row(s), none from live website fetch
- AVA (ava.be) — 2 evidence row(s), none from live website fetch
- Maisons du Monde (maisonsdumonde.com) — 2 evidence row(s), none from live website fetch
- La Foir'Fouille (lafoirfouille.fr) — 2 evidence row(s), none from live website fetch
- Pepco (pepco.eu) — 2 evidence row(s), none from live website fetch
- Jula (jula.se) — 2 evidence row(s), none from live website fetch
- Tokmanni (tokmanni.fi) — 2 evidence row(s), none from live website fetch
- Puuilo (puuilo.fi) — 2 evidence row(s), none from live website fetch
- Bauhaus (bauhaus.info) — 2 evidence row(s), none from live website fetch

### Website flags: 23 (informational — unreachable/missing website)
- Dunelm (dunelm.com) — flags: website_unreachable
- The Range (therange.co.uk) — flags: website_unreachable
- Home Bargains (homebargains.co.uk) — flags: website_unreachable
- B&Q (diy.com) — flags: website_unreachable
- Argos (argos.co.uk) — flags: website_unreachable
- Robert Dyas (robertdyas.co.uk) — flags: website_unreachable
- Hobbycraft (hobbycraft.co.uk) — flags: website_unreachable
- The White Company (thewhitecompany.com) — flags: website_unreachable
- Wayfair UK (wayfair.co.uk) — flags: website_unreachable
- ProCook (procook.co.uk) — flags: website_unreachable
- Studio (studio.co.uk) — flags: website_unreachable
- Woodie's (woodies.ie) — flags: website_unreachable
- EZ Living Interiors (ezliving-interiors.ie) — flags: website_unreachable
- Action (action.com) — flags: website_unreachable
- Hema (hema.com) — flags: website_unreachable
- AVA (ava.be) — flags: website_unreachable
- Maisons du Monde (maisonsdumonde.com) — flags: website_unreachable
- La Foir'Fouille (lafoirfouille.fr) — flags: website_unreachable
- Pepco (pepco.eu) — flags: website_unreachable
- Jula (jula.se) — flags: website_unreachable
- Tokmanni (tokmanni.fi) — flags: website_unreachable
- Puuilo (puuilo.fi) — flags: website_unreachable
- Bauhaus (bauhaus.info) — flags: website_unreachable

### Approved with fit < 40: 0 (review — approval vs score mismatch)

### Possible name duplicates: 0 (review — domain dedupe cannot catch name variants)

## Soley B2B (soley-b2b) — 50 companies, 38 flags

### Zero evidence: 0 (CRITICAL — every company must have traceable evidence)

### Outside target geography: 0 (review — may still be valid (configurable targeting))

### Buyer type off-target: 0 (review — may be a genuine buyer with an unusual type label)

### Thin evidence (no website corroboration): 19 (informational — seed evidence only)
- Bell Equipment (bellequipment.com) — 2 evidence row(s), none from live website fetch
- AARD Mining Equipment (aardme.co.za) — 2 evidence row(s), none from live website fetch
- Lasec (lasec.com) — 2 evidence row(s), none from live website fetch
- United Scientific (unitedscientific.co.za) — 2 evidence row(s), none from live website fetch
- Bearing Man Group (bmgworld.net) — 2 evidence row(s), none from live website fetch
- Invincible Valves (invinciblevalves.co.za) — 2 evidence row(s), none from live website fetch
- Eskom (eskom.co.za) — 2 evidence row(s), none from live website fetch
- Transnet (transnet.net) — 2 evidence row(s), none from live website fetch
- ArcelorMittal South Africa (arcelormittalsa.com) — 2 evidence row(s), none from live website fetch
- AfriSam (afrisam.com) — 2 evidence row(s), none from live website fetch
- Bidco Africa (bidcoafrica.com) — 2 evidence row(s), none from live website fetch
- Flour Mills of Nigeria (fmnplc.com) — 2 evidence row(s), none from live website fetch
- OCP Group (ocpgroup.ma) — 2 evidence row(s), none from live website fetch
- Juhayna Food Industries (juhayna.com) — 2 evidence row(s), none from live website fetch
- TANESCO (tanesco.co.tz) — 2 evidence row(s), none from live website fetch
- ZESCO (zesco.co.zm) — 2 evidence row(s), none from live website fetch
- Debswana (debswana.com) — 2 evidence row(s), none from live website fetch
- NamPower (nampower.com.na) — 2 evidence row(s), none from live website fetch
- Sonangol (sonangol.co.ao) — 2 evidence row(s), none from live website fetch

### Website flags: 19 (informational — unreachable/missing website)
- Bell Equipment (bellequipment.com) — flags: website_unreachable
- AARD Mining Equipment (aardme.co.za) — flags: website_unreachable
- Lasec (lasec.com) — flags: website_unreachable
- United Scientific (unitedscientific.co.za) — flags: website_unreachable
- Bearing Man Group (bmgworld.net) — flags: website_unreachable
- Invincible Valves (invinciblevalves.co.za) — flags: website_unreachable
- Eskom (eskom.co.za) — flags: website_unreachable
- Transnet (transnet.net) — flags: website_unreachable
- ArcelorMittal South Africa (arcelormittalsa.com) — flags: website_unreachable
- AfriSam (afrisam.com) — flags: website_unreachable
- Bidco Africa (bidcoafrica.com) — flags: website_unreachable
- Flour Mills of Nigeria (fmnplc.com) — flags: website_unreachable
- OCP Group (ocpgroup.ma) — flags: website_unreachable
- Juhayna Food Industries (juhayna.com) — flags: website_unreachable
- TANESCO (tanesco.co.tz) — flags: website_unreachable
- ZESCO (zesco.co.zm) — flags: website_unreachable
- Debswana (debswana.com) — flags: website_unreachable
- NamPower (nampower.com.na) — flags: website_unreachable
- Sonangol (sonangol.co.ao) — flags: website_unreachable

### Approved with fit < 40: 0 (review — approval vs score mismatch)

### Possible name duplicates: 0 (review — domain dedupe cannot catch name variants)

## Cross-brand overlap

Companies present in both brands: 0 (shared identity across workspaces is by design; per-brand status/scores stay independent).
