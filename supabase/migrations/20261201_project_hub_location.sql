-- Hub «Mis proyectos»: tipo, centro y dirección con ubicación (mapa y clima del emplazamiento).
alter table public.projects
  add column if not exists project_type text,
  add column if not exists center text,
  add column if not exists address text,
  add column if not exists lat double precision,
  add column if not exists lng double precision;
