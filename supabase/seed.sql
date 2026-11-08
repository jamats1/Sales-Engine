-- Seed: the two brand workspaces (idempotent).
-- Users are created via Supabase Auth (Dashboard or `supabase auth` CLI);
-- then link them:
--   insert into memberships (user_id, brand_id, role)
--   select '<auth-user-uuid>', id, 'admin' from brands where slug = 'soley-b2b';

insert into brands (slug, name, domain, active, target_config, scoring_config)
values
  (
    'soley-b2b',
    'Soley B2B',
    'soleyb2b.com',
    true,
    '{
      "positioning": "China industrial sourcing, OEM/ODM, QC, logistics",
      "geography": "Africa first; globally configurable",
      "defaultCountries": ["ZA","NG","KE","GH","TZ","EG","DZ","MA","ET","ZM","UG","RW","SN","CI","MU","BW","NA","MZ","AO","CD"],
      "industries": ["engineering","manufacturing","mining","utilities","energy","construction","laboratory","testing equipment","industrial equipment","agriculture machinery","hospital","medical equipment","water treatment","oil and gas","telecom infrastructure"],
      "buyerTypes": ["industrial end user","technical distributor","procurement organization","manufacturer","utility","mine","hospital","engineering lab","EPC contractor"],
      "industryKeywords": ["industrial","engineering","manufacturing","factory","mining","mine","utility","power","energy","laboratory","lab","testing","equipment","machinery","machine","instrument","automation","fabrication","steel","cement","processing","plant","hospital","medical","water","borehole","generator","solar","electrical"],
      "buyerKeywords": ["distributor","procurement","sourcing","import","importer","supply","supplies","manufacturer","contractor","epc","projects","tenders","oem","end user","engineering services","technical","wholesale industrial"],
      "signalKeywords": ["looking for suppliers","sourcing from china","import from china","tender","request for quotation","rfq","expansion","new plant","procurement notice","distributor wanted","seeking distributors","partnership"],
      "negativeKeywords": ["bank","banking","insurance","fashion","apparel","clothing","media","publishing","software","saas","marketing agency","real estate","cosmetics","comics","gaming","sports retail","consulting firm"]
    }'::jsonb,
    '{"weights": {"industry": 30, "buyerRole": 25, "sourcing": 20, "signal": 15, "geography": 10}}'::jsonb
  ),
  (
    'huanda-shop',
    'Huanda Shop',
    'huanda.shop',
    true,
    '{
      "positioning": "Home organization, no-drill storage, homeware, wholesale and private label",
      "geography": "UK, Ireland, Europe; globally configurable",
      "defaultCountries": ["GB","IE","DE","FR","NL","BE","ES","IT","SE","DK","NO","FI","AT","PL","PT","CZ"],
      "industries": ["homeware","home organisation","home organization","storage","kitchenware","household goods","home retail","garden","furniture","diy","variety retail","discount retail","e-commerce home","marketplace seller"],
      "buyerTypes": ["retail chain","homeware distributor","e-commerce seller","importer","private label brand","wholesaler","hospitality buyer","marketplace seller"],
      "industryKeywords": ["homeware","home","storage","organisation","organization","kitchen","bathroom","household","retail","shop","store","garden","furniture","decor","décor","living","interior","diy","discount","variety","lifestyle"],
      "buyerKeywords": ["retailer","retail chain","distributor","wholesale","wholesaler","importer","e-commerce","ecommerce","online store","marketplace","amazon seller","private label","own brand","sourcing","buyer","hospitality","hotel supplies"],
      "signalKeywords": ["own brand","private label","sourcing","new range","category expansion","supplier wanted","wholesale enquiry","trade account","bulk","import"],
      "negativeKeywords": ["bank","banking","insurance","fashion","apparel","clothing","electronics","appliance manufacturer","grocery","supermarket food","software","saas","telecom","pharmaceutical","oil","fuel","logistics","automotive","jewelry","jewellery","cosmetics"]
    }'::jsonb,
    '{"weights": {"industry": 30, "buyerRole": 25, "sourcing": 20, "signal": 15, "geography": 10}}'::jsonb
  )
on conflict (slug) do update set
  name = excluded.name,
  domain = excluded.domain,
  target_config = excluded.target_config,
  scoring_config = excluded.scoring_config;

-- Auto-create a profile row when an auth user signs up.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
