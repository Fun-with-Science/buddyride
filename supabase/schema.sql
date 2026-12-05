-- BuddyRide database (Supabase / Postgres).
-- Riders sign in with Supabase Auth. Each rider can only read and change their own rows
-- (row-level security). Crash incidents are written and read only by the server
-- (secret key), because hospitals and family tracking links see them, not other riders.

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 80),
  call_me text not null default '' check (char_length(call_me) <= 40),
  phone text check (char_length(phone) <= 20),
  age int check (age between 5 and 120),
  blood_group text check (blood_group in ('A+','A-','B+','B-','AB+','AB-','O+','O-','Unknown')),
  allergies text not null default '' check (char_length(allergies) <= 200),
  conditions text not null default '' check (char_length(conditions) <= 200),
  companion_name text not null default 'Ridey' check (char_length(companion_name) <= 24),
  voice text not null default 'krishna' check (char_length(voice) <= 24),
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- emergency contacts
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  relation text not null default '' check (char_length(relation) <= 40),
  phone text not null default '' check (char_length(phone) <= 20),
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists contacts_user_idx on public.contacts (user_id, position);

-- ---------------------------------------------------------------- ride history
create table if not exists public.rides (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz,
  duration_s int check (duration_s >= 0),
  distance_m int check (distance_m >= 0),
  start_place text check (char_length(start_place) <= 120),
  end_place text check (char_length(end_place) <= 120),
  incidents int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists rides_user_idx on public.rides (user_id, started_at desc);

-- ---------------------------------------------------------------- crash incidents (server only)
create table if not exists public.incidents (
  id text primary key,
  user_id uuid references auth.users (id) on delete set null,
  status text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists incidents_created_idx on public.incidents (created_at desc);

-- ---------------------------------------------------------------- row-level security
alter table public.profiles enable row level security;
alter table public.contacts enable row level security;
alter table public.rides enable row level security;
alter table public.incidents enable row level security;

drop policy if exists "own profile read" on public.profiles;
drop policy if exists "own profile write" on public.profiles;
drop policy if exists "own profile update" on public.profiles;
create policy "own profile read" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "own profile write" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "own profile update" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "own contacts" on public.contacts;
create policy "own contacts" on public.contacts for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "own rides" on public.rides;
create policy "own rides" on public.rides for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
-- incidents: no policies on purpose. Only the server (secret key) can read or write them.

-- The Data API does not expose new tables by itself in this project; grant exactly what the app needs.
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.contacts to authenticated;
grant select, insert, update, delete on public.rides to authenticated;
grant all on public.profiles, public.contacts, public.rides, public.incidents to service_role;
revoke all on public.incidents from anon, authenticated;

-- ---------------------------------------------------------------- keep updated_at fresh
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
drop trigger if exists incidents_touch on public.incidents;
create trigger incidents_touch before update on public.incidents for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- profile row for every new rider
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, call_me)
  values (
    new.id,
    coalesce(left(new.raw_user_meta_data ->> 'name', 80), ''),
    coalesce(left(split_part(new.raw_user_meta_data ->> 'name', ' ', 1), 40), '')
  )
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
