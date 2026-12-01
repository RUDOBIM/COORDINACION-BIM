-- Integrantes virtuales (sin correo), columna de acceso y roles Administrador / Operativo / Visualizador.
-- Aplicada en Supabase el 2026-12-01 (ver migraciones team_virtual_members_access_roles y member_status_revoke_anon).
alter table public.project_members alter column email drop not null;
alter table public.project_members add column if not exists access text not null default 'activo';
alter table public.project_members add constraint project_members_access_check check (access in ('activo','sin_acceso'));
alter table public.project_members add constraint project_members_name_or_email check (email is not null or coalesce(display_name,'') <> '');
alter table public.project_members drop constraint project_members_role_check;
update public.project_members set role = 'operativo' where role in ('coordinador','disciplina');
update public.project_members set role = 'visualizador' where role = 'lector';
alter table public.project_members alter column role set default 'visualizador';
alter table public.project_members add constraint project_members_role_check check (role in ('admin','operativo','visualizador'));
-- funciones private.member_role / can_coordinate / can_edit, políticas de project_members,
-- trigger private.guard_member_change y función public.member_status: ver la migración aplicada.
revoke execute on function public.member_status(uuid) from public, anon;
grant execute on function public.member_status(uuid) to authenticated;
