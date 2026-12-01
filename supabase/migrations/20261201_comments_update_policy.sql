-- Permite editar comentarios de la plataforma: su autor o un coordinador del proyecto.
create policy comments_update on public.clash_comments for update
  using ((author_id = (select auth.uid())) or private.can_coordinate(project_id))
  with check ((author_id = (select auth.uid())) or private.can_coordinate(project_id));
