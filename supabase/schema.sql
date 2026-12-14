-- StreamControl: isolated encrypted vault storage.
-- Apply only to the dedicated StreamControl Supabase project.
begin;
create table public.streamcontrol_vaults (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  envelope jsonb not null check (
    jsonb_typeof(envelope) = 'object'
    and envelope ?& array['v','salt','iv','data']
    and envelope->>'v' = '1'
    and jsonb_typeof(envelope->'salt') = 'string'
    and jsonb_typeof(envelope->'iv') = 'string'
    and jsonb_typeof(envelope->'data') = 'string'
    and length(envelope->>'salt') = 24
    and length(envelope->>'iv') = 16
    and length(envelope->>'data') between 24 and 10000000
  ),
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
alter table public.streamcontrol_vaults enable row level security;
revoke all on public.streamcontrol_vaults from public, anon, authenticated;
grant select, insert, update on public.streamcontrol_vaults to authenticated;
create policy "Owner reads own vault" on public.streamcontrol_vaults
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Owner inserts own vault" on public.streamcontrol_vaults
  for insert to authenticated with check ((select auth.uid()) = user_id and revision = 1);
create policy "Owner updates own vault" on public.streamcontrol_vaults
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create function public.streamcontrol_vault_revision()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'Vault owner cannot change';
  end if;
  if new.revision is distinct from old.revision + 1 then
    raise exception 'Invalid revision';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.streamcontrol_vault_revision() from public, anon, authenticated;
create trigger streamcontrol_vault_revision before update on public.streamcontrol_vaults
for each row execute function public.streamcontrol_vault_revision();
commit;
