-- Broken Tech Logo Challenge: Supabase schema.
-- Run this once in Supabase > SQL Editor > New query > Run.
-- Security model: all tables have Row Level Security ENABLED with NO policies, and anon/authenticated roles have no
-- privileges. Nothing can be read or written with the public (anon) key. Only the server (service-role key, kept in
-- Vercel environment variables) touches these tables, after validating every request.

create table if not exists public.games (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^[A-Z0-9]{4,12}$'),
  status           text not null default 'lobby' check (status in ('lobby','running','finished','closed')),
  questions        jsonb,                         -- shuffled options + correct answers (server-side secret)
  started_at_ms    bigint,
  paused_at_ms     bigint,
  paused_total_ms  bigint not null default 0,
  created_at_ms    bigint not null
);

create table if not exists public.players (
  id             uuid primary key default gen_random_uuid(),
  game_id        uuid not null references public.games(id) on delete cascade,
  public_id      text not null,
  token_hash     text not null,                   -- sha-256 of the player's secret token (token itself is never stored)
  name           text not null check (char_length(name) between 1 and 20),
  joined_at_ms   bigint not null,
  last_seen_ms   bigint not null,
  unique (game_id, token_hash),
  unique (game_id, public_id)
);

create table if not exists public.answers (
  id               bigserial primary key,
  game_id          uuid not null references public.games(id) on delete cascade,
  player_id        uuid not null references public.players(id) on delete cascade,
  q_index          smallint not null check (q_index between 0 and 19),
  choice           smallint not null check (choice between 0 and 3),
  correct          boolean not null,
  points           integer not null check (points between 0 and 150),
  answered_at_ms   bigint not null,
  unique (player_id, q_index)                     -- one answer per player per question; the first one wins
);
create index if not exists answers_game_q_idx on public.answers (game_id, q_index);
create index if not exists players_game_idx on public.players (game_id);
create index if not exists games_created_idx on public.games (created_at_ms desc);

-- Leaderboard: totals over questions with index < p_upto (so standings change only when a question is revealed).
create or replace function public.game_board(p_game uuid, p_upto int)
returns table (public_id text, name text, score bigint, correct bigint, joined_at_ms bigint, last_seen_ms bigint)
language sql stable as $$
  select p.public_id, p.name,
         coalesce(sum(a.points) filter (where a.q_index < p_upto), 0)::bigint,
         coalesce(count(*) filter (where a.correct and a.q_index < p_upto), 0)::bigint,
         p.joined_at_ms, p.last_seen_ms
  from public.players p
  left join public.answers a on a.player_id = p.id
  where p.game_id = p_game
  group by p.id;
$$;

-- Lock everything down.
alter table public.games   enable row level security;
alter table public.players enable row level security;
alter table public.answers enable row level security;
revoke all on public.games, public.players, public.answers from anon, authenticated;
revoke all on sequence public.answers_id_seq from anon, authenticated;
revoke execute on function public.game_board(uuid, int) from public, anon, authenticated;
grant  execute on function public.game_board(uuid, int) to service_role;
