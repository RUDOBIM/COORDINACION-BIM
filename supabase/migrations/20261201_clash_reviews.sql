-- Revisión persistente del visor «Intersección 3D»: anotaciones + vista de cámara por clash y ronda.
create table if not exists public.clash_reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  round_id uuid not null references public.rounds(id) on delete cascade,
  clash_key text not null,
  annotations jsonb not null default '[]'::jsonb,
  camera jsonb,
  updated_by uuid default auth.uid(),
  updated_by_name text,
  updated_at timestamptz not null default now(),
  unique (round_id, clash_key)
);
alter table public.clash_reviews enable row level security;
create policy clash_reviews_read on public.clash_reviews for select to authenticated using (private.is_member(project_id));
create policy clash_reviews_ins on public.clash_reviews for insert to authenticated with check (private.can_edit(project_id));
create policy clash_reviews_upd on public.clash_reviews for update to authenticated using (private.can_edit(project_id)) with check (private.can_edit(project_id));
create policy clash_reviews_del on public.clash_reviews for delete to authenticated using (private.can_edit(project_id));
create index if not exists clash_reviews_round_idx on public.clash_reviews(round_id);
