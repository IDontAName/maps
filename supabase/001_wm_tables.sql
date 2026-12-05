-- War map tables. Only the warmap-api edge function (service role) reads or writes these.
-- RLS is on with no policies, so the public key cannot touch them directly.

create table if not exists public.wm_maps (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  image_path text,                       -- object path in the private "wm-maps" storage bucket
  img_w int, img_h int,                  -- natural image size in pixels
  scale jsonb not null default '{}'::jsonb,   -- {ax,ay,bx,by (0..1), days, mode}
  terrain jsonb not null default '{}'::jsonb,  -- painted mountain grid {cols, rows, data(base64 bits)}
  is_default boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wm_sides (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null default '#888888',
  template jsonb not null default '[]'::jsonb,  -- default info rows for a new city of this side
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.wm_cities (
  id uuid primary key default gen_random_uuid(),
  map_id uuid not null references public.wm_maps(id) on delete cascade,
  name text not null,
  x double precision not null, y double precision not null,   -- 0..1 across the map image
  side_id uuid references public.wm_sides(id) on delete set null,
  is_capital boolean not null default false,
  hidden boolean not null default false,          -- hidden from players
  stats jsonb not null default '[]'::jsonb,       -- [{id,label,kind,value|null,hidden}]
  notes text not null default '',                 -- players can read
  dm_notes text not null default '',              -- DM only
  updated_at timestamptz not null default now()
);
create index if not exists wm_cities_map on public.wm_cities(map_id);

create table if not exists public.wm_troops (
  id uuid primary key default gen_random_uuid(),
  map_id uuid not null references public.wm_maps(id) on delete cascade,
  side_id uuid references public.wm_sides(id) on delete set null,
  name text not null,
  x double precision not null, y double precision not null,
  force_type text not null default 'ground',   -- dragon | flier | ground (no mixed forces)
  speed int not null default 3,                -- 1-5 speed stat for dragons and gryphons; 3 = the map's scale
  status text not null default '',
  hidden boolean not null default false,
  stats jsonb not null default '[]'::jsonb,
  notes text not null default '',
  dm_notes text not null default '',
  updated_at timestamptz not null default now()
);
create index if not exists wm_troops_map on public.wm_troops(map_id);

create table if not exists public.wm_log (
  id bigint generated always as identity primary key,
  map_id uuid references public.wm_maps(id) on delete cascade,
  body text not null,
  at timestamptz not null default now()
);
create index if not exists wm_log_map on public.wm_log(map_id, at desc);

create table if not exists public.wm_meta (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.wm_meta(key, value) values ('rev', '0'::jsonb) on conflict do nothing;
insert into public.wm_meta(key, value) values ('rules', '{}'::jsonb) on conflict do nothing;

alter table public.wm_maps   enable row level security;
alter table public.wm_sides  enable row level security;
alter table public.wm_cities enable row level security;
alter table public.wm_troops enable row level security;
alter table public.wm_log    enable row level security;
alter table public.wm_meta   enable row level security;

-- Bumped after every write so viewers know to refresh.
create or replace function public.wm_bump_rev() returns bigint
language sql security definer set search_path = public as $$
  update public.wm_meta set value = to_jsonb(coalesce((value)::text::bigint, 0) + 1), updated_at = now()
  where key = 'rev' returning (value)::text::bigint;
$$;
revoke all on function public.wm_bump_rev() from public, anon, authenticated;

-- Private bucket for map images; the edge function hands out short-lived signed links.
insert into storage.buckets (id, name, public) values ('wm-maps', 'wm-maps', false) on conflict (id) do nothing;
