-- Raw recordings. One recording can be used by several edits; the file is deleted once every
-- edit that uses it has had its film downloaded.
create table recordings (
  id uuid primary key default gen_random_uuid(),
  path text,
  original_name text not null,
  size_bytes bigint,
  duration real,
  width int,
  height int,
  fps real,
  probe jsonb not null default '{}'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);

create table edits (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  status text not null default 'draft'
    check (status in ('draft', 'preparing', 'review', 'rendering', 'done', 'failed')),
  format text check (format in ('short', 'long')),
  hospital text,
  recording_id uuid references recordings(id),
  speaker jsonb not null default '{}'::jsonb,
  plan jsonb,
  plan_source text,
  timeline jsonb,
  settings jsonb not null default '{}'::jsonb,
  progress real not null default 0,
  message text,
  film_path text,
  film_downloaded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index edits_status_idx on edits (status);
create index edits_updated_idx on edits (updated_at desc);

-- B-roll per slide. Kept after the film is made.
create table brolls (
  id uuid primary key default gen_random_uuid(),
  edit_id uuid not null references edits(id) on delete cascade,
  slide int not null,
  kind text not null check (kind in ('video', 'photo')),
  path text,
  source_url text,
  original_name text,
  duration real,
  width int,
  height int,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (edit_id, slide)
);

-- Background work: Google Drive downloads, joining parts, renders.
create table jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('download', 'join', 'render')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  edit_id uuid references edits(id) on delete cascade,
  progress real not null default 0,
  message text,
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_edit_idx on jobs (edit_id);

-- The one brand: logos, plate, colours, fonts, end screens, music, per-hospital assets.
create table brand_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
