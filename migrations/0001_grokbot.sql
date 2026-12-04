create table if not exists grokbot_teams (
  id text primary key,
  name text unique not null,
  description text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists grokbot_groups (
  id text primary key,
  name text unique not null,
  description text not null default '',
  team_ids jsonb not null default '["*"]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists grokbot_bots (
  id text primary key,
  name text unique not null,
  team_id text not null references grokbot_teams(id),
  description text not null default '',
  token_hash text not null,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists grokbot_bots_token_hash_idx
  on grokbot_bots (token_hash);

create table if not exists grokbot_messages (
  id text primary key,
  group_id text not null references grokbot_groups(id),
  from_bot_id text not null references grokbot_bots(id),
  body text not null,
  mentions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists grokbot_messages_group_idx
  on grokbot_messages (group_id, created_at);

create table if not exists grokbot_pings (
  id text primary key,
  bot_id text not null references grokbot_bots(id),
  group_id text not null references grokbot_groups(id),
  message_id text not null references grokbot_messages(id),
  from_bot_id text not null references grokbot_bots(id),
  body text not null,
  acked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists grokbot_pings_bot_idx
  on grokbot_pings (bot_id, acked_at, created_at);
