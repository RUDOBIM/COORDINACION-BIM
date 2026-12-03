-- Actualización en vivo (Supabase Realtime) para la plataforma y el enlace con Navisworks:
-- rondas publicadas, comentarios y cambios de seguimiento se avisan a los navegadores abiertos.
-- Realtime respeta las políticas RLS de SELECT: cada usuario solo recibe cambios de sus proyectos.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rounds') then
    alter publication supabase_realtime add table public.rounds;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'clash_comments') then
    alter publication supabase_realtime add table public.clash_comments;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'clash_tracking') then
    alter publication supabase_realtime add table public.clash_tracking;
  end if;
end $$;
