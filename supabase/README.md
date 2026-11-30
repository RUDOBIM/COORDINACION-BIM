# Base de datos (Supabase)

Proyecto Supabase: **bimloading-coordinacion** (`yxtlggmrfedvuumljppa`, región us-east-1).
El esquema ya está aplicado. Migraciones aplicadas, en orden:

1. `core_schema` – tablas `projects`, `project_members`, `rounds`, `clash_tests`, `clashes`,
   `clash_tracking`, `clash_comments`, `models`, `profiles`; triggers de alta de usuario y de
   proyecto; buckets de Storage `models` (≤ 50 MB) y `clash-images`; RLS por miembro de proyecto.
2. `harden_helper_functions` – funciones de permisos movidas al esquema `private`
   (`member_role`, `is_member`, `can_edit`, `can_coordinate`, `is_admin`) y `public.my_role()`.
3. `performance_tuning` – índices y políticas optimizadas.

## Roles
| Rol | Puede |
|---|---|
| admin | Todo, incluido invitar/quitar integrantes y borrar el proyecto |
| coordinador | Rondas, generar interferencias, biblioteca de modelos, asignaciones |
| disciplina | Comentar y actualizar seguimiento (responsable, fecha, estado) |
| lector | Solo consulta |

## Modelo de seguimiento
Cada interferencia tiene una **llave estable** (`clash_key`): el GUID de Navisworks o, para la
detección web, un GUID determinista calculado con la pareja de elementos + nombre del test.
`clash_tracking` guarda responsable, fecha compromiso, prioridad y estado **por llave**, así el
seguimiento y los comentarios persisten de una ronda a otra. Si una interferencia marcada como
resuelta reaparece en una ronda nueva, se reabre automáticamente.
