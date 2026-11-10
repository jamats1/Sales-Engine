-- 0010_corporate_registration.sql
-- Stage 3c: corporate vendor-registration programmes (design v2 §13).
--
-- Extends supplier_registration_opportunities.jurisdiction with 'corporate'
-- so corporate/mining/vendor-onboarding programmes (Anglo American, mining
-- houses, hospital groups, hotel chains…) live in the SAME Phase F
-- assessment pipeline as government portals — same eligibility engine,
-- same brand relevance, same human-gated applications.
--
-- Forward-only, no table rewrite: drop/re-add the CHECK constraint.
-- All existing rows remain valid (the new set is a superset).

alter table supplier_registration_opportunities
  drop constraint if exists supplier_registration_opportunities_jurisdiction_check;
alter table supplier_registration_opportunities
  add constraint supplier_registration_opportunities_jurisdiction_check
  check (jurisdiction in ('national','state_province','municipal','soe',
    'institutional','multilateral','corporate'));
