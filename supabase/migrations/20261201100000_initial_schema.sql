create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  legacy_imported_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  student_name text not null default '',
  daily_goal_minutes integer not null default 300 check (daily_goal_minutes >= 0),
  weekly_goal_minutes integer not null default 2100 check (weekly_goal_minutes >= 0),
  default_timer_minutes integer not null default 50 check (default_timer_minutes between 1 and 600),
  timer_presets integer[] not null default array[25, 45, 50, 60],
  alarm_enabled boolean not null default true,
  alarm_volume integer not null default 75 check (alarm_volume between 0 and 100),
  alarm_sound text not null default 'Chime' check (alarm_sound in ('Chime', 'Bell', 'Soft')),
  notification_enabled boolean not null default false,
  theme text not null default 'Light' check (theme in ('Light', 'Dark')),
  updated_at timestamptz not null default now()
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  legacy_id text,
  name text not null check (length(trim(name)) > 0),
  color text not null,
  daily_goal_minutes integer not null default 60 check (daily_goal_minutes >= 0),
  weekly_goal_minutes integer not null default 420 check (weekly_goal_minutes >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, legacy_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  legacy_id text,
  subject_id uuid not null,
  title text not null check (length(trim(title)) > 0),
  description text not null default '',
  study_date date not null,
  estimated_minutes integer not null check (estimated_minutes > 0),
  priority text not null check (priority in ('Low', 'Medium', 'High')),
  status text not null check (status in ('Pending', 'In Progress', 'Completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, legacy_id),
  constraint tasks_subject_owner_fk
    foreign key (user_id, subject_id) references public.subjects (user_id, id) on delete cascade
);

create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  legacy_id text,
  subject_id uuid,
  subject_name text not null,
  task_id uuid,
  task_title text,
  topic text not null,
  planned_minutes integer not null check (planned_minutes > 0),
  actual_seconds integer not null default 0 check (actual_seconds >= 0),
  started_at timestamptz not null,
  ended_at timestamptz,
  status text not null check (status in ('Active', 'Paused', 'Completed', 'Cancelled')),
  accumulated_seconds integer not null default 0 check (accumulated_seconds >= 0),
  running_since timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, legacy_id),
  constraint study_sessions_subject_owner_fk
    foreign key (user_id, subject_id) references public.subjects (user_id, id) on delete set null (subject_id),
  constraint study_sessions_task_owner_fk
    foreign key (user_id, task_id) references public.tasks (user_id, id) on delete set null (task_id),
  constraint study_sessions_timer_state_check check (
    (status = 'Active' and running_since is not null and ended_at is null)
    or (status = 'Paused' and running_since is null and ended_at is null)
    or (status in ('Completed', 'Cancelled') and running_since is null and ended_at is not null)
  )
);

create index tasks_user_study_date_idx on public.tasks (user_id, study_date);
create index study_sessions_user_started_at_idx on public.study_sessions (user_id, started_at desc);
create index study_sessions_user_subject_idx on public.study_sessions (user_id, subject_id);

create unique index study_sessions_one_open_session_per_user
  on public.study_sessions (user_id)
  where status in ('Active', 'Paused');

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger user_settings_set_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;

  insert into public.user_settings (user_id, student_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (user_id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.subjects enable row level security;
alter table public.tasks enable row level security;
alter table public.study_sessions enable row level security;

create policy "Profiles are private to their owner"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "Users can create their own profile"
  on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Users manage their own settings"
  on public.user_settings for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage their own subjects"
  on public.subjects for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage their own tasks"
  on public.tasks for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage their own study sessions"
  on public.study_sessions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.profiles, public.user_settings, public.subjects, public.tasks, public.study_sessions from anon;
grant select, insert, update on public.profiles, public.user_settings, public.subjects, public.tasks, public.study_sessions to authenticated;
grant delete on public.user_settings, public.subjects, public.tasks, public.study_sessions to authenticated;
