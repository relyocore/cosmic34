-- ============================================================================
--  Vaidik AI Pandit - Complete Database Schema
--  Run this top-to-bottom in Supabase SQL Editor
--  (Project -> SQL Editor -> New query -> paste -> RUN)
--
--  Idempotent: safe to re-run. Drops and re-creates policies/triggers cleanly.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. EXTENSIONS
-- ---------------------------------------------------------------------------
create extension if not exists "pgcrypto";   -- gen_random_uuid()
create extension if not exists "citext";     -- case-insensitive text (emails)


-- ---------------------------------------------------------------------------
-- 1. SHARED HELPER FUNCTIONS
-- ---------------------------------------------------------------------------

-- Generic updated_at trigger
create or replace function public.tg_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;


-- ---------------------------------------------------------------------------
-- 2. PROFILES
--    One row per auth.users row. Auto-created via trigger on user signup
--    so that auth/callback never breaks with "no profile found".
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  email           citext,
  full_name       text,
  avatar_url      text,
  date_of_birth   date,
  time_of_birth   time,
  place_of_birth  text,
  gender          text check (gender in ('male', 'female', 'other')),
  onboarded       boolean not null default false,
  -- soft preferences (room to grow without migrations)
  preferences     jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on table  public.profiles is 'User profile + birth chart inputs for Vaidik AI Pandit';
comment on column public.profiles.preferences is 'Free-form user prefs (theme, language, notification toggles, etc.)';

create index if not exists profiles_email_idx       on public.profiles (email);
create index if not exists profiles_onboarded_idx   on public.profiles (onboarded);

-- updated_at trigger
drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.tg_set_updated_at();

-- RLS
alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own"
  on public.profiles for delete
  using (auth.uid() = id);


-- ---------------------------------------------------------------------------
-- 3. AUTO-CREATE PROFILE ON SIGNUP
--    Whenever a new user lands in auth.users (email signup OR OAuth),
--    we drop a row into public.profiles so the rest of the app has
--    something to read. onboarded=false until birth-detail form submitted.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(new.email, '@', 1)
    ),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep email/avatar in sync when user updates them through Supabase Auth
create or replace function public.handle_user_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
     set email      = new.email,
         avatar_url = coalesce(new.raw_user_meta_data ->> 'avatar_url', avatar_url),
         full_name  = coalesce(profiles.full_name,
                               new.raw_user_meta_data ->> 'full_name',
                               new.raw_user_meta_data ->> 'name')
   where id = new.id;
  return new;
end;
$$;

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update of email, raw_user_meta_data on auth.users
  for each row execute function public.handle_user_update();


-- ---------------------------------------------------------------------------
-- 4. CONVERSATIONS
-- ---------------------------------------------------------------------------
create table if not exists public.conversations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  title       text not null default 'New consultation',
  last_message_preview text,
  message_count int  not null default 0,
  is_pinned   boolean not null default false,
  is_archived boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.conversations is 'A chat thread between a user and the AI pandit';

create index if not exists conversations_user_updated_idx
  on public.conversations (user_id, updated_at desc);

create index if not exists conversations_user_pinned_idx
  on public.conversations (user_id, is_pinned, updated_at desc)
  where is_archived = false;

-- updated_at trigger
drop trigger if exists conversations_set_updated_at on public.conversations;
create trigger conversations_set_updated_at
  before update on public.conversations
  for each row execute function public.tg_set_updated_at();

-- RLS
alter table public.conversations enable row level security;

drop policy if exists "conversations_select_own" on public.conversations;
create policy "conversations_select_own"
  on public.conversations for select
  using (auth.uid() = user_id);

drop policy if exists "conversations_insert_own" on public.conversations;
create policy "conversations_insert_own"
  on public.conversations for insert
  with check (auth.uid() = user_id);

drop policy if exists "conversations_update_own" on public.conversations;
create policy "conversations_update_own"
  on public.conversations for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "conversations_delete_own" on public.conversations;
create policy "conversations_delete_own"
  on public.conversations for delete
  using (auth.uid() = user_id);


-- ---------------------------------------------------------------------------
-- 5. MESSAGES
-- ---------------------------------------------------------------------------
create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  role            text not null check (role in ('user', 'assistant', 'system')),
  content         text not null,
  -- attachments: array of { url, type: 'image', name?, size?, width?, height? }
  attachments     jsonb not null default '[]'::jsonb,
  -- token accounting / model info, useful for billing & debugging
  model           text,
  prompt_tokens   int,
  completion_tokens int,
  total_tokens    int,
  metadata        jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  -- a message must have either text content OR at least one attachment
  constraint messages_has_payload check (
    length(coalesce(content, '')) > 0
    or jsonb_array_length(attachments) > 0
  )
);

-- For older databases that already had this table, add the new column
alter table public.messages
  add column if not exists attachments jsonb not null default '[]'::jsonb;

comment on table public.messages is 'Individual chat turns inside a conversation';

create index if not exists messages_conversation_created_idx
  on public.messages (conversation_id, created_at asc);

create index if not exists messages_user_created_idx
  on public.messages (user_id, created_at desc);

-- RLS
alter table public.messages enable row level security;

drop policy if exists "messages_select_own" on public.messages;
create policy "messages_select_own"
  on public.messages for select
  using (auth.uid() = user_id);

drop policy if exists "messages_insert_own" on public.messages;
create policy "messages_insert_own"
  on public.messages for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  );

drop policy if exists "messages_update_own" on public.messages;
create policy "messages_update_own"
  on public.messages for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "messages_delete_own" on public.messages;
create policy "messages_delete_own"
  on public.messages for delete
  using (auth.uid() = user_id);


-- ---------------------------------------------------------------------------
-- 6. CONVERSATION ROLLUP TRIGGER
--    On every new message, bump the parent conversation's updated_at,
--    keep a rolling preview, and increment message_count.
--    Saves a SELECT in the API layer.
-- ---------------------------------------------------------------------------
create or replace function public.tg_messages_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations
     set updated_at           = now(),
         message_count        = message_count + 1,
         last_message_preview = left(new.content, 200)
   where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists messages_after_insert on public.messages;
create trigger messages_after_insert
  after insert on public.messages
  for each row execute function public.tg_messages_after_insert();

-- Keep message_count honest if rows get deleted
create or replace function public.tg_messages_after_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.conversations
     set message_count = greatest(message_count - 1, 0)
   where id = old.conversation_id;
  return old;
end;
$$;

drop trigger if exists messages_after_delete on public.messages;
create trigger messages_after_delete
  after delete on public.messages
  for each row execute function public.tg_messages_after_delete();


-- ---------------------------------------------------------------------------
-- 7. REALTIME
--    Enable realtime so the UI can stream conversation list changes
--    without polling. Safe to re-run.
-- ---------------------------------------------------------------------------
do $$
begin
  -- Add tables to realtime publication if not already there
  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'conversations'
  ) then
    execute 'alter publication supabase_realtime add table public.conversations';
  end if;

  if not exists (
    select 1
      from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public'
       and tablename = 'messages'
  ) then
    execute 'alter publication supabase_realtime add table public.messages';
  end if;
end $$;


-- ---------------------------------------------------------------------------
-- 8. STORAGE: AVATARS BUCKET
--    Public-read bucket so <img src=avatar_url> works without signed URLs,
--    but only the owner can upload/update/delete their own files.
--    Files must be under <user_id>/... path.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists "Avatars are publicly readable" on storage.objects;
create policy "Avatars are publicly readable"
  on storage.objects for select
  using (bucket_id = 'avatars');

drop policy if exists "Users upload their own avatar" on storage.objects;
create policy "Users upload their own avatar"
  on storage.objects for insert
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users update their own avatar" on storage.objects;
create policy "Users update their own avatar"
  on storage.objects for update
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users delete their own avatar" on storage.objects;
create policy "Users delete their own avatar"
  on storage.objects for delete
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );


-- ---------------------------------------------------------------------------
-- 8b. STORAGE: CHAT-IMAGES BUCKET
--    Public-read so the model and the UI can both display images via URL.
--    Owner-only write/update/delete. Path convention: <user_id>/<filename>.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-images',
  'chat-images',
  true,
  10485760,                       -- 10 MB max per file
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
)
on conflict (id) do update
  set public            = excluded.public,
      file_size_limit   = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Chat images are publicly readable" on storage.objects;
create policy "Chat images are publicly readable"
  on storage.objects for select
  using (bucket_id = 'chat-images');

drop policy if exists "Users upload their own chat images" on storage.objects;
create policy "Users upload their own chat images"
  on storage.objects for insert
  with check (
    bucket_id = 'chat-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users update their own chat images" on storage.objects;
create policy "Users update their own chat images"
  on storage.objects for update
  using (
    bucket_id = 'chat-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users delete their own chat images" on storage.objects;
create policy "Users delete their own chat images"
  on storage.objects for delete
  using (
    bucket_id = 'chat-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );


-- ---------------------------------------------------------------------------
-- 9. BACKFILL
--    If users already exist in auth.users (e.g. you signed up before
--    running this schema), make sure each one has a profiles row.
-- ---------------------------------------------------------------------------
insert into public.profiles (id, email, full_name, avatar_url)
select
  u.id,
  u.email,
  coalesce(
    u.raw_user_meta_data ->> 'full_name',
    u.raw_user_meta_data ->> 'name',
    split_part(u.email, '@', 1)
  ),
  u.raw_user_meta_data ->> 'avatar_url'
from auth.users u
on conflict (id) do nothing;


-- ============================================================================
--  Done. You can verify with:
--    select id, email, onboarded from public.profiles;
--    select id, title, message_count from public.conversations;
-- ============================================================================
