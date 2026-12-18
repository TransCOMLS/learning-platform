-- TransCOM exam system on PostgreSQL. One table per Code.gs SHEETS entry is made by server/store-pg.js as sheets appear:
-- exam."<Sheet>" (pos int primary key, _n int = row length, one jsonb column per header). pos 1 holds the header row,
-- data rows start at pos 2 (as in the Sheet). Cell values are JSON; a date is {"$d": ms}, null {"$null": 1}, undefined {"$u": 1}.
create schema if not exists exam;

create table if not exists exam._sheets (
  name      text primary key,
  ord       bigserial,
  hidden    boolean not null default false,
  max_cols  int not null default 26,
  cols      jsonb not null default '[]'      -- column name of each position (from the header when it is a plain name, else c<n>)
);

-- Script Properties that are not secrets (secrets come from Railway Variables EXAM_PROP_<NAME>, never stored here)
create table if not exists exam._props (
  k text primary key,
  v text not null
);

create table if not exists exam.folders (
  id text primary key, name text, parent text, trashed boolean not null default false, sharing text
);

create table if not exists exam.files (
  id text primary key, folder text, name text, type text, size int, trashed boolean not null default false, sharing text,
  bytes bytea
);

-- Server generation (store-pg.js takeGeneration): a save from an older server process is refused
create table if not exists exam._meta (
  k text primary key,
  v bigint not null
);

-- Mail waiting for the Gmail API sender (server/mail.js)
create table if not exists exam.outbox (
  id         bigserial primary key,
  created_at timestamptz not null default now(),
  msg        jsonb not null,
  state      text not null default 'new',     -- new | sent | failed
  tries      int not null default 0,
  next_at    timestamptz not null default now(),
  sent_at    timestamptz,
  error      text
);
create index if not exists outbox_due on exam.outbox (next_at) where state = 'new';

-- Timed jobs (server/schedule.js): one row per job per Bangkok day, so a restart never runs a job twice
create table if not exists exam.job_runs (
  job         text not null,
  day         text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  error       text,
  primary key (job, day)
);
