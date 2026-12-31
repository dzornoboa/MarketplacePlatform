-- Consistent request lifecycle across Deal Requests, Match Access, Connections and Follows.
-- New requests must not duplicate any non-withdrawn request for the same pair/deal.
-- Withdrawn requests may be reused or re-submitted through the existing RPC.
-- This enforces server rules even if the browser is bypassed or two submits race.

create or replace function private.guard_unique_member_request()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid;
  counterpart uuid;
  keytext text;
  duplicate_exists boolean;
begin
  if tg_table_name = 'expressions_of_interest' then
    actor := new.applicant_id;
    select o.owner_user_id into counterpart from public.opportunities o where o.id = new.opportunity_id;
    if counterpart is null then raise exception 'Deal not found'; end if;
    keytext := 'deal:' || new.applicant_id::text || ':' || new.opportunity_id::text;
  elsif tg_table_name = 'introductions' then
    actor := new.requester_id;
    select o.owner_user_id into counterpart from public.opportunities o where o.id = new.opportunity_id;
    if counterpart is null then raise exception 'Deal not found'; end if;
    keytext := 'introduction:' || new.requester_id::text || ':' || new.opportunity_id::text;
  elsif tg_table_name = 'connections' then
    actor := new.requester_id;
    counterpart := new.addressee_id;
    keytext := 'connection:' || least(actor, counterpart)::text || ':' || greatest(actor, counterpart)::text || ':' || coalesce(new.opportunity_id::text, 'general');
  else
    raise exception 'Unsupported request table';
  end if;

  if actor is null or counterpart is null or actor = counterpart then
    raise exception 'You cannot request access to yourself or to your own deal';
  end if;

  -- A withdrawn request is not an active transaction and may stay withdrawn.
  -- A new/renewed live request must not bypass an already existing request.
  if new.status::text = 'withdrawn' then return new; end if;

  -- Do not permit changing declined or accepted requests back to active by
  -- editing the row; re-submission requires an explicitly withdrawn request.
  if tg_op = 'UPDATE' then
    if old.status::text <> 'withdrawn'
      and new.status::text in ('submitted', 'requested', 'pending')
      and new.status::text is distinct from old.status::text then
      raise exception 'This request cannot be restarted unless it was withdrawn first';
    end if;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(keytext, 0));

  if tg_table_name = 'expressions_of_interest' then
    select exists (
      select 1 from public.expressions_of_interest e
      where e.applicant_id = new.applicant_id and e.opportunity_id = new.opportunity_id
        and e.status::text <> 'withdrawn'
        and (tg_op = 'INSERT' or e.id <> new.id)
    ) into duplicate_exists;
  elsif tg_table_name = 'introductions' then
    select exists (
      select 1 from public.introductions i
      where i.requester_id = new.requester_id and i.opportunity_id = new.opportunity_id
        and i.status::text <> 'withdrawn'
        and (tg_op = 'INSERT' or i.id <> new.id)
    ) into duplicate_exists;
  else
    select exists (
      select 1 from public.connections c
      where ((c.requester_id = actor and c.addressee_id = counterpart)
          or (c.requester_id = counterpart and c.addressee_id = actor))
        and c.opportunity_id is not distinct from new.opportunity_id
        and c.status::text <> 'withdrawn'
        and (tg_op = 'INSERT' or c.id <> new.id)
    ) into duplicate_exists;
  end if;

  if duplicate_exists then
    raise exception 'A request for this member or deal already exists. Withdraw it before requesting again';
  end if;

  -- Cross-workflow restriction applies to member-submitted requests only.
  -- Approved deal workflows can legitimately create follow-on records as staff
  -- or service role (e.g. connections and Deal Rooms after approval).
  if new.opportunity_id is not null and actor = auth.uid()
    and new.status::text in ('submitted', 'requested', 'pending') then
    if tg_table_name = 'connections' and not exists (
      select 1 from public.opportunities o
      where o.id = new.opportunity_id and o.owner_user_id = new.addressee_id
    ) then
      raise exception 'The selected member does not own this deal';
    end if;
    if tg_table_name <> 'expressions_of_interest' and exists (
      select 1 from public.expressions_of_interest e
      where e.applicant_id = actor and e.opportunity_id = new.opportunity_id
        and e.status::text <> 'withdrawn'
    ) then
      raise exception 'A deal request already exists. Withdraw it before requesting access again';
    end if;
    if tg_table_name <> 'introductions' and exists (
      select 1 from public.introductions i
      where i.requester_id = actor and i.opportunity_id = new.opportunity_id
        and i.status::text <> 'withdrawn'
    ) then
      raise exception 'An introduction request already exists. Withdraw it before requesting access again';
    end if;
    if tg_table_name <> 'connections' and exists (
      select 1 from public.connections c
      where c.requester_id = actor and c.opportunity_id = new.opportunity_id
        and c.status::text <> 'withdrawn'
    ) then
      raise exception 'A connection request for this deal already exists. Withdraw it before requesting again';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_single_deal_request on public.expressions_of_interest;
create trigger guard_single_deal_request
before insert or update of status,applicant_id,opportunity_id
on public.expressions_of_interest for each row
execute function private.guard_unique_member_request();

drop trigger if exists guard_single_introduction on public.introductions;
create trigger guard_single_introduction
before insert or update of status,requester_id,opportunity_id
on public.introductions for each row
execute function private.guard_unique_member_request();

drop trigger if exists guard_single_connection on public.connections;
create trigger guard_single_connection
before insert or update of status,requester_id,addressee_id,opportunity_id
on public.connections for each row
execute function private.guard_unique_member_request();

create or replace function private.guard_self_follow()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.follower_id = new.following_id then
    raise exception 'You cannot follow your own account';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_self_follow on public.follows;
create trigger guard_self_follow before insert or update of follower_id,following_id
on public.follows for each row execute function private.guard_self_follow();

-- Before deploying: test existing RPCs (especially withdraw/re-submit,
-- accepted connections, and staff-approved introductions) in a staging copy.
-- The existing RPCs must reuse a withdrawn row when a unique DB constraint
-- disallows inserting another row for the same member and opportunity.
