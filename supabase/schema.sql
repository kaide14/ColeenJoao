create extension if not exists pgcrypto;

create table if not exists public.rsvps (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique,
  guest_name text not null check (char_length(btrim(guest_name)) between 2 and 120),
  attendance_status text not null check (attendance_status in ('attending', 'declined')),
  number_of_guests integer not null check (
    (attendance_status = 'attending' and number_of_guests between 1 and 50)
    or (attendance_status = 'declined' and number_of_guests = 0)
  ),
  guest_message text check (guest_message is null or char_length(guest_message) <= 1000),
  notification_sent boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists rsvps_created_at_idx on public.rsvps (created_at desc);
create index if not exists rsvps_attendance_status_idx on public.rsvps (attendance_status);
create index if not exists rsvps_guest_name_lower_idx on public.rsvps (lower(guest_name));

create table if not exists public.wedding_settings (
  id text primary key default 'main' check (id = 'main'),
  total_invited_guests integer check (total_invited_guests is null or total_invited_guests between 0 and 10000),
  updated_at timestamptz not null default now()
);

insert into public.wedding_settings (id)
values ('main')
on conflict (id) do nothing;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists rsvps_set_updated_at on public.rsvps;
create trigger rsvps_set_updated_at
before update on public.rsvps
for each row execute function public.set_updated_at();

drop trigger if exists wedding_settings_set_updated_at on public.wedding_settings;
create trigger wedding_settings_set_updated_at
before update on public.wedding_settings
for each row execute function public.set_updated_at();

create or replace function public.is_wedding_admin()
returns boolean
language sql
stable
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role' = 'wedding_admin', false);
$$;

revoke all on function public.is_wedding_admin() from public, anon;
grant execute on function public.is_wedding_admin() to authenticated;

alter table public.rsvps enable row level security;
alter table public.wedding_settings enable row level security;

drop policy if exists "Admins can view RSVPs" on public.rsvps;
create policy "Admins can view RSVPs"
on public.rsvps for select to authenticated
using (public.is_wedding_admin());

drop policy if exists "Admins can update RSVPs" on public.rsvps;
create policy "Admins can update RSVPs"
on public.rsvps for update to authenticated
using (public.is_wedding_admin())
with check (public.is_wedding_admin());

drop policy if exists "Admins can delete RSVPs" on public.rsvps;
create policy "Admins can delete RSVPs"
on public.rsvps for delete to authenticated
using (public.is_wedding_admin());

drop policy if exists "Admins can view wedding settings" on public.wedding_settings;
create policy "Admins can view wedding settings"
on public.wedding_settings for select to authenticated
using (public.is_wedding_admin());

drop policy if exists "Admins can insert wedding settings" on public.wedding_settings;
create policy "Admins can insert wedding settings"
on public.wedding_settings for insert to authenticated
with check (public.is_wedding_admin());

drop policy if exists "Admins can update wedding settings" on public.wedding_settings;
create policy "Admins can update wedding settings"
on public.wedding_settings for update to authenticated
using (public.is_wedding_admin())
with check (public.is_wedding_admin());

revoke all on public.rsvps, public.wedding_settings from anon, authenticated;
grant select, update, delete on public.rsvps to authenticated;
grant select, insert, update on public.wedding_settings to authenticated;
grant all on public.rsvps, public.wedding_settings to service_role;
