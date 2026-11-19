-- Widen commercial_opportunities.origin to add 'email_reply' - a qualifying
-- email reply (RFQ, positive interest, a meeting request, ...) now creates or
-- advances a real pipeline opportunity instead of going nowhere after the AI
-- classifies it. Postgres supports modifying a CHECK constraint directly,
-- unlike SQLite (see app's 0018_reply_driven_opportunities for the SQLite
-- rebuild-table equivalent).
alter table commercial_opportunities
  drop constraint commercial_opportunities_origin_check;

alter table commercial_opportunities
  add constraint commercial_opportunities_origin_check
  check (origin in (
    'contract_driven', 'independent_demand', 'vendor_registration', 'manual', 'email_reply'
  ));
