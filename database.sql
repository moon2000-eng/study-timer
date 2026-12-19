create extension if not exists "pgcrypto";

create type app_role as enum ('admin','teacher','staff');
create type student_status as enum ('active','transferred','graduated');
create type attendance_status as enum ('present','absent','late','excused');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  role app_role not null default 'staff',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  start_date date not null,
  end_date date not null,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint academic_year_dates check (end_date > start_date)
);

create table public.school_grades (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  stage text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(stage,name)
);

create table public.class_sections (
  id uuid primary key default gen_random_uuid(),
  grade_id uuid not null references public.school_grades(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  name text not null,
  room text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(grade_id,academic_year_id,name)
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  student_number text not null unique,
  full_name text not null,
  birth_date date,
  gender text check (gender in ('male','female')),
  address text,
  guardian_name text,
  guardian_phone text,
  status student_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.teachers (
  id uuid primary key default gen_random_uuid(),
  employee_number text not null unique,
  full_name text not null,
  phone text,
  email text,
  subject_name text,
  hire_date date,
  profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text unique,
  stage text,
  grade_id uuid references public.school_grades(id) on delete set null,
  teacher_id uuid references public.teachers(id) on delete set null,
  max_score numeric(6,2) not null default 100 check (max_score > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(name,grade_id)
);

create table public.student_enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  section_id uuid not null references public.class_sections(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(student_id,academic_year_id)
);

create table public.teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  section_id uuid not null references public.class_sections(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(teacher_id,subject_id,section_id,academic_year_id)
);

create table public.timetables (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.class_sections(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete restrict,
  teacher_id uuid not null references public.teachers(id) on delete restrict,
  day_of_week smallint not null check(day_of_week between 0 and 6),
  period_number smallint not null check(period_number > 0),
  start_time time not null,
  end_time time not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint timetable_time_check check(end_time > start_time),
  unique(section_id,day_of_week,period_number),
  unique(teacher_id,day_of_week,start_time,end_time)
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  section_id uuid not null references public.class_sections(id) on delete cascade,
  attendance_date date not null,
  status attendance_status not null,
  note text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(student_id,section_id,attendance_date)
);

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  section_id uuid not null references public.class_sections(id) on delete cascade,
  title text not null,
  assessment_date date not null,
  max_score numeric(6,2) not null check(max_score > 0),
  created_at timestamptz not null default now()
);

create table public.student_grades (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  score numeric(6,2) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(student_id,assessment_id),
  constraint grade_score_range check(score >= 0)
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id),
  action text not null,
  table_name text,
  record_id text,
  details jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.validate_student_grade()
returns trigger language plpgsql as $$
declare
  allowed numeric(6,2);
begin
  select max_score into allowed from public.assessments where id=new.assessment_id;
  if allowed is null then
    raise exception 'assessment not found';
  end if;
  if new.score < 0 or new.score > allowed then
    raise exception 'grade must be between 0 and %', allowed;
  end if;
  return new;
end $$;

drop trigger if exists validate_student_grade on public.student_grades;
create trigger validate_student_grade before insert or update on public.student_grades
for each row execute function public.validate_student_grade();

create index students_name_idx on public.students(full_name);
create index students_number_idx on public.students(student_number);
create index enrollments_section_idx on public.student_enrollments(section_id,academic_year_id);
create index attendance_lookup_idx on public.attendance(attendance_date,section_id);
create index timetable_lookup_idx on public.timetables(section_id,day_of_week);
create index grades_lookup_idx on public.student_grades(student_id,assessment_id);

create or replace function public.handle_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at=now(); return new; end; $$;

do $$ declare t text; begin
  foreach t in array array['profiles','academic_years','school_grades','class_sections','students','teachers','subjects','student_enrollments','attendance','student_grades','timetables']
  loop execute format('drop trigger if exists set_updated_at on public.%I; create trigger set_updated_at before update on public.%I for each row execute function public.handle_updated_at()',t,t);
  end loop;
end $$;

create or replace function public.current_role()
returns app_role language sql stable security definer set search_path=public as $$
  select role from public.profiles where id=auth.uid()
$$;

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public
as $$ select public.current_role()='admin' $$;

create or replace function public.is_teacher_of_section(section uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists (
    select 1 from public.teacher_assignments ta
    join public.teachers t on t.id=ta.teacher_id
    where ta.section_id=section and t.profile_id=auth.uid()
  )
$$;

alter table public.profiles enable row level security;
alter table public.academic_years enable row level security;
alter table public.school_grades enable row level security;
alter table public.class_sections enable row level security;
alter table public.students enable row level security;
alter table public.teachers enable row level security;
alter table public.subjects enable row level security;
alter table public.student_enrollments enable row level security;
alter table public.teacher_assignments enable row level security;
alter table public.timetables enable row level security;
alter table public.attendance enable row level security;
alter table public.assessments enable row level security;
alter table public.student_grades enable row level security;
alter table public.audit_logs enable row level security;

create policy profiles_self on public.profiles for select using(id=auth.uid() or public.is_admin());
create policy profiles_admin_update on public.profiles for update using(public.is_admin()) with check(public.is_admin());
create policy profiles_admin_insert on public.profiles for insert with check(public.is_admin());

create policy academic_read on public.academic_years for select using(auth.role()='authenticated');
create policy academic_manage on public.academic_years for all using(public.is_admin()) with check(public.is_admin());
create policy grades_read on public.school_grades for select using(auth.role()='authenticated');
create policy grades_manage on public.school_grades for all using(public.is_admin() or public.current_role()='staff') with check(public.is_admin() or public.current_role()='staff');
create policy sections_read on public.class_sections for select using(auth.role()='authenticated');
create policy sections_manage on public.class_sections for all using(public.is_admin() or public.current_role()='staff') with check(public.is_admin() or public.current_role()='staff');

create policy students_read on public.students for select using(public.is_admin() or public.current_role()='staff' or exists(select 1 from student_enrollments se join teacher_assignments ta on ta.section_id=se.section_id join teachers t on t.id=ta.teacher_id where se.student_id=students.id and t.profile_id=auth.uid()));
create policy students_manage on public.students for all using(public.is_admin() or public.current_role()='staff') with check(public.is_admin() or public.current_role()='staff');
create policy enrollments_manage on public.student_enrollments for all using(public.is_admin() or public.current_role()='staff') with check(public.is_admin() or public.current_role()='staff');

create policy teachers_read on public.teachers for select using(auth.role()='authenticated');
create policy teachers_manage on public.teachers for all using(public.is_admin() or public.current_role()='staff') with check(public.is_admin() or public.current_role()='staff');
create policy subjects_read on public.subjects for select using(auth.role()='authenticated');
create policy subjects_manage on public.subjects for all using(public.is_admin() or public.current_role()='staff') with check(public.is_admin() or public.current_role()='staff');
create policy assignments_read on public.teacher_assignments for select using(auth.role()='authenticated');
create policy assignments_manage on public.teacher_assignments for all using(public.is_admin() or public.current_role()='staff') with check(public.is_admin() or public.current_role()='staff');

create policy timetable_read on public.timetables for select using(auth.role()='authenticated');
create policy timetable_manage on public.timetables for all using(public.is_admin() or public.current_role()='staff') with check(public.is_admin() or public.current_role()='staff');

create policy attendance_read on public.attendance for select using(public.is_admin() or public.current_role()='staff' or public.is_teacher_of_section(section_id));
create policy attendance_manage on public.attendance for all using(public.is_admin() or public.current_role()='staff' or public.is_teacher_of_section(section_id)) with check(public.is_admin() or public.current_role()='staff' or public.is_teacher_of_section(section_id));

create policy assessments_read on public.assessments for select using(auth.role()='authenticated');
create policy assessments_manage on public.assessments for all using(public.is_admin() or public.is_teacher_of_section(section_id)) with check(public.is_admin() or public.is_teacher_of_section(section_id));
create policy grades_read on public.student_grades for select using(public.is_admin() or public.current_role()='staff' or exists(select 1 from assessments a where a.id=student_grades.assessment_id and public.is_teacher_of_section(a.section_id)));
create policy grades_manage on public.student_grades for all using(public.is_admin() or exists(select 1 from assessments a where a.id=student_grades.assessment_id and public.is_teacher_of_section(a.section_id))) with check(public.is_admin() or exists(select 1 from assessments a where a.id=student_grades.assessment_id and public.is_teacher_of_section(a.section_id)));

create policy audit_read on public.audit_logs for select using(public.is_admin());
create policy audit_insert on public.audit_logs for insert with check(auth.uid() is not null);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,full_name,email,role)
  values (new.id,coalesce(new.raw_user_meta_data->>'full_name',split_part(new.email,'@',1)),new.email,'staff')
  on conflict(id) do update set email=excluded.email,full_name=coalesce(profiles.full_name,excluded.full_name);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();
