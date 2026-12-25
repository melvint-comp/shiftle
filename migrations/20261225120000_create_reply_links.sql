-- Reply links: a member of staff opens a private link, sees one request, and answers yes or no.
--
-- The rota itself is never sent here. A row holds one first name, one change and one answer.
-- Nobody has an account, so possession of a random token is the only credential:
--   * tokens are stored as SHA-256 hashes, so reading the tables does not reveal a working link
--   * anon has no grant on the tables and there are no policies, so the Data API cannot list them
--   * the functions below are the only way in, and each returns only what its token covers

create table public.requests (
  id           uuid primary key default gen_random_uuid(),
  manage_hash  text not null unique,
  outcome      text not null default 'open' check (outcome in ('open', 'confirmed', 'stood_down')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '3 days'
);
create index requests_created_idx on public.requests (created_at);
create index requests_expires_idx on public.requests (expires_at);

create table public.asks (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references public.requests (id) on delete cascade,
  ref          text not null check (char_length(ref) between 1 and 80),
  token_hash   text not null unique,
  first_name   text not null check (char_length(first_name) between 1 and 40),
  place        text not null check (char_length(place) between 1 and 60),
  to_label     text not null check (char_length(to_label) between 1 and 80),
  from_label   text check (char_length(from_label) between 1 and 80),
  answer       text check (answer in ('yes', 'no')),
  answered_at  timestamptz,
  withdrawn    boolean not null default false,
  unique (request_id, ref)
);

alter table public.requests enable row level security;
alter table public.asks enable row level security;
revoke all on public.requests, public.asks from public, anon, authenticated;

create schema private;

create function private.hash_token(p_token text) returns text
language sql immutable set search_path = ''
as $$ select encode(sha256(convert_to(p_token, 'UTF8')), 'hex') $$;

create function private.insert_asks(p_request uuid, p_place text, p_asks jsonb) returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_ask jsonb;
  v_token text;
  v_links jsonb := '[]'::jsonb;
begin
  if p_asks is null or jsonb_typeof(p_asks) <> 'array' or jsonb_array_length(p_asks) not between 1 and 6 then
    raise exception 'Send between 1 and 6 asks' using errcode = '22023';
  end if;
  if (select count(*) from public.asks where request_id = p_request) + jsonb_array_length(p_asks) > 30 then
    raise exception 'Too many asks for one absence' using errcode = '22023';
  end if;
  for v_ask in select * from jsonb_array_elements(p_asks) loop
    v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    insert into public.asks (request_id, ref, token_hash, first_name, place, to_label, from_label)
    values (p_request, v_ask->>'ref', private.hash_token(v_token), v_ask->>'first_name', p_place,
            v_ask->>'to_label', nullif(v_ask->>'from_label', ''));
    v_links := v_links || jsonb_build_object('ref', v_ask->>'ref', 'token', v_token);
  end loop;
  return v_links;
end $$;

-- Starts a request. Returns the manager's token and one token for each ask. They are not recoverable later.
create function public.create_request(p_place text, p_asks jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_manage text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  delete from public.requests where expires_at < now();
  -- A ceiling for the whole site, so a script cannot fill the free database.
  if (select count(*) from public.requests where created_at > now() - interval '1 hour') >= 300 then
    raise exception 'Reply links are busy, try again later' using errcode = '53400';
  end if;
  insert into public.requests (manage_hash) values (private.hash_token(v_manage)) returning id into v_id;
  return jsonb_build_object('manage_token', v_manage, 'links', private.insert_asks(v_id, p_place, p_asks));
end $$;

-- Adds asks after somebody says no and the plan changes.
create function public.add_asks(p_manage text, p_place text, p_asks jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  select id into v_id from public.requests
   where manage_hash = private.hash_token(p_manage) and outcome = 'open' and expires_at > now()
   for update;
  if v_id is null then raise exception 'This request has closed' using errcode = 'P0002'; end if;
  return private.insert_asks(v_id, p_place, p_asks);
end $$;

-- What the person asked can see: their own ask, and nothing about anyone else.
create function public.view_ask(p_token text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'first_name', a.first_name, 'place', a.place, 'to_label', a.to_label, 'from_label', a.from_label,
    'answer', a.answer,
    'state', case when r.expires_at <= now() then 'expired'
                  when a.withdrawn or r.outcome = 'stood_down' then 'stood_down'
                  when r.outcome = 'confirmed' then 'confirmed' else 'open' end)
  from public.asks a join public.requests r on r.id = a.request_id
  where a.token_hash = private.hash_token(p_token)
$$;

-- Records one answer. The row lock means a second tap, or a second device, cannot overwrite the first.
create function public.answer_ask(p_token text, p_yes boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_ask public.asks;
begin
  if p_yes is null then raise exception 'Answer yes or no' using errcode = '22023'; end if;
  select a.* into v_ask from public.asks a where a.token_hash = private.hash_token(p_token) for update;
  if v_ask.id is null then return null; end if;
  update public.asks a set answer = case when p_yes then 'yes' else 'no' end, answered_at = now()
    from public.requests r
   where a.id = v_ask.id and r.id = a.request_id
     and a.answer is null and not a.withdrawn and r.outcome = 'open' and r.expires_at > now();
  return public.view_ask(p_token);
end $$;

-- The manager's view: which refs have answered. No names come back.
create function public.request_status(p_manage text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'outcome', r.outcome, 'expired', r.expires_at <= now(),
    'answers', coalesce((select jsonb_object_agg(a.ref, a.answer) from public.asks a
                          where a.request_id = r.id and a.answer is not null), '{}'::jsonb))
  from public.requests r where r.manage_hash = private.hash_token(p_manage)
$$;

create function public.withdraw_asks(p_manage text, p_refs text[]) returns void
language sql security definer set search_path = ''
as $$
  update public.asks a set withdrawn = true from public.requests r
   where r.id = a.request_id and r.manage_hash = private.hash_token(p_manage) and a.ref = any (p_refs)
$$;

create function public.close_request(p_manage text, p_confirmed boolean) returns void
language sql security definer set search_path = ''
as $$
  update public.requests set outcome = case when p_confirmed then 'confirmed' else 'stood_down' end
   where manage_hash = private.hash_token(p_manage) and outcome = 'open'
$$;

revoke execute on all functions in schema private from public;
revoke execute on function public.create_request(text, jsonb), public.add_asks(text, text, jsonb),
  public.view_ask(text), public.answer_ask(text, boolean), public.request_status(text),
  public.withdraw_asks(text, text[]), public.close_request(text, boolean) from public;
grant execute on function public.create_request(text, jsonb), public.add_asks(text, text, jsonb),
  public.view_ask(text), public.answer_ask(text, boolean), public.request_status(text),
  public.withdraw_asks(text, text[]), public.close_request(text, boolean) to anon, authenticated;
