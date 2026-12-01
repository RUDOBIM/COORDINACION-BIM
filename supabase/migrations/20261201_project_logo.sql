-- logo de la empresa/cliente por proyecto (migración project_logo, aplicada vía MCP)
alter table public.projects add column if not exists logo_path text;
