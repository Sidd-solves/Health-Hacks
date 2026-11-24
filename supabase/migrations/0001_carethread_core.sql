-- CareThread core schema. Re-runnable from zero (see scripts/db-reset.ts).
-- All data is FICTIONAL. Storage only: no user accounts; the actor comes with
-- each request. Only server code holding the service-role key touches data.

create table if not exists public.patients (
  id text primary key,
  data jsonb not null,
  fictional boolean not null default true check (fictional)
);

create table if not exists public.documents (
  id text primary key,
  patient_id text null,
  type text not null,
  status text not null,
  title text not null,
  text text not null,
  meta jsonb not null default '{}'::jsonb, -- author, org, source, 4 dates, issues, full Document snapshot
  content_hash text not null unique,
  amends text null,
  mime_type text null,
  created_at timestamptz not null default now()
);
create index if not exists documents_patient_idx on public.documents (patient_id);

create table if not exists public.events (
  seq bigserial primary key,
  id text not null unique,
  patient_id text not null,
  type text not null,
  recorded_at timestamptz not null,
  effective_at timestamptz null,
  actor jsonb not null,
  payload jsonb not null,
  meaningful boolean not null default false,
  supersedes text null,
  idempotency_key text null unique
);
create index if not exists events_patient_time_idx on public.events (patient_id, recorded_at, seq);

-- The event log is append-only: corrections are new events that supersede old ones.
create or replace function public.events_reject_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'events is append-only: % is not allowed', tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

drop trigger if exists events_no_update on public.events;
create trigger events_no_update before update or delete on public.events
  for each row execute function public.events_reject_mutation();

drop trigger if exists events_no_truncate on public.events;
create trigger events_no_truncate before truncate on public.events
  for each statement execute function public.events_reject_mutation();

create table if not exists public.ai_runs (
  id text primary key,
  patient_id text not null,
  step text not null,
  model text not null,
  prompt_version text not null,
  trigger text not null,
  status text not null check (status in ('running', 'succeeded', 'failed')),
  error text null,
  started_at timestamptz not null,
  wall_started_at timestamptz null, -- real time (the demo clock may be frozen)
  finished_at timestamptz null,
  input_document_ids text[] not null default '{}',
  output jsonb null,
  needs_human_review boolean not null default false,
  input_tokens int null,
  output_tokens int null,
  latency_ms int null,
  cache_hit boolean null
);
create index if not exists ai_runs_patient_idx on public.ai_runs (patient_id, started_at);

create table if not exists public.ai_cache (
  key text primary key, -- hash of step + model + promptVersion + inputs
  response jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.demo_state (
  id int primary key default 1 check (id = 1),
  clock timestamptz null,
  scenario text not null default 'none'
);
insert into public.demo_state (id) values (1) on conflict (id) do nothing;

-- Demo reset needs to clear case data even though events are append-only. It
-- runs as a SECURITY DEFINER function that disables the guard for its own
-- statement only; nothing else can delete events.
create or replace function public.carethread_demo_reset() returns void
language plpgsql security definer set search_path = public as $$
begin
  alter table public.events disable trigger events_no_update;
  alter table public.events disable trigger events_no_truncate;
  truncate public.events restart identity;
  alter table public.events enable trigger events_no_update;
  alter table public.events enable trigger events_no_truncate;
  delete from public.ai_runs;
  delete from public.documents;
  delete from public.patients;
  update public.demo_state set clock = null, scenario = 'none' where id = 1;
end;
$$;
revoke all on function public.carethread_demo_reset() from public, anon, authenticated;

-- RLS on every table with NO anon/authenticated policies: the anon key reads nothing.
alter table public.patients enable row level security;
alter table public.documents enable row level security;
alter table public.events enable row level security;
alter table public.ai_runs enable row level security;
alter table public.ai_cache enable row level security;
alter table public.demo_state enable row level security;

revoke all on public.patients, public.documents, public.events, public.ai_runs, public.ai_cache, public.demo_state
  from anon, authenticated;
