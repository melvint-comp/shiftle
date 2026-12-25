-- A yes can be taken back until the manager confirms, and the manager confirms exactly who is working.

-- Records an answer. A yes can be taken back until the manager confirms, because plans change and
-- thumbs slip. A no stands, because the manager may already be asking somebody else.
-- Locking the request means an answer and a confirmation cannot cross.
create or replace function public.answer_ask(p_token text, p_yes boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_request public.requests;
begin
  if p_yes is null then raise exception 'Answer yes or no' using errcode = '22023'; end if;
  select r.* into v_request from public.requests r join public.asks a on a.request_id = r.id
   where a.token_hash = private.hash_token(p_token) for update of r;
  if v_request.id is null then return null; end if;
  if v_request.outcome = 'open' and v_request.expires_at > now() then
    update public.asks a set answer = case when p_yes then 'yes' else 'no' end, answered_at = now()
     where a.token_hash = private.hash_token(p_token) and not a.withdrawn
       and (a.answer is null or (a.answer = 'yes' and not p_yes));
  end if;
  return public.view_ask(p_token);
end $$;

-- Replaced by the two functions below.
drop function public.close_request(text, boolean);

-- Confirms the change. False, with nothing confirmed, if one of these people has just taken back a yes.
create function public.confirm_request(p_manage text, p_refs text[]) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  select id into v_id from public.requests
   where manage_hash = private.hash_token(p_manage) and outcome = 'open' for update;
  if exists (select 1 from public.asks where request_id = v_id and ref = any (p_refs) and answer = 'no') then
    return false;
  end if;
  -- Someone may have agreed in person and never tapped. Their link must still tell them they're working,
  -- and everyone else's must say they aren't needed.
  update public.asks set answer = 'yes', answered_at = now()
   where request_id = v_id and ref = any (p_refs) and answer is null;
  update public.asks set withdrawn = true where request_id = v_id and ref <> all (p_refs);
  update public.requests set outcome = 'confirmed' where id = v_id;
  return true;
end $$;

create function public.stand_down_request(p_manage text) returns void
language sql security definer set search_path = ''
as $$
  update public.requests set outcome = 'stood_down'
   where manage_hash = private.hash_token(p_manage) and outcome = 'open'
$$;

revoke execute on function public.confirm_request(text, text[]), public.stand_down_request(text) from public;
grant execute on function public.confirm_request(text, text[]), public.stand_down_request(text) to anon, authenticated;
