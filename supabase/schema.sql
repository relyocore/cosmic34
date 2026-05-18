-- ============================================================================
-- Vaidik AI Pandit - Database Schema
-- Run this in Supabase SQL Editor (Project → SQL Editor → New query)
-- ============================================================================

-- 1. PROFILES TABLE -----------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  date_of_birth date not null,
  time_of_birth time,
  place_of_birth text not null,
  gender text,
  avatar_url text,
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Profiles: select own" on public.profiles;
create policy "Profiles: select own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Profiles: insert own" on public.profiles;
create policy "Profiles: insert own"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "Profiles: update own" on public.profiles;
create policy "Profiles: update own"
  on public.profiles for update
  using (auth.uid() = id);


-- 2. CONVERSATIONS TABLE ------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New consultation',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversations_user_id_idx
  on public.conversations(user_id, updated_at desc);

alter table public.conversations enable row level security;

drop policy if exists "Conversations: select own" on public.conversations;
create policy "Conversations: select own"
  on public.conversations for select
  using (auth.uid() = user_id);

drop policy if exists "Conversations: insert own" on public.conversations;
create policy "Conversations: insert own"
  on public.conversations for insert
  with check (auth.uid() = user_id);

drop policy if exists "Conversations: update own" on public.conversations;
create policy "Conversations: update own"
  on public.conversations for update
  using (auth.uid() = user_id);

drop policy if exists "Conversations: delete own" on public.conversations;
create policy "Conversations: delete own"
  on public.conversations for delete
  using (auth.uid() = user_id);


-- 3. MESSAGES TABLE -----------------------------------------------------------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_idx
  on public.messages(conversation_id, created_at asc);

alter table public.messages enable row level security;

drop policy if exists "Messages: select own" on public.messages;
create policy "Messages: select own"
  on public.messages for select
  using (auth.uid() = user_id);

drop policy if exists "Messages: insert own" on public.messages;
create policy "Messages: insert own"
  on public.messages for insert
  with check (auth.uid() = user_id);

drop policy if exists "Messages: delete own" on public.messages;
create policy "Messages: delete own"
  on public.messages for delete
  using (auth.uid() = user_id);


-- 4. UPDATED_AT TRIGGERS ------------------------------------------------------
create or replace function public.tg_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.tg_set_updated_at();

drop trigger if exists conversations_set_updated_at on public.conversations;
create trigger conversations_set_updated_at
  before update on public.conversations
  for each row execute function public.tg_set_updated_at();
