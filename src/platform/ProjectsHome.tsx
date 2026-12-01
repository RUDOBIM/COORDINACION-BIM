import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { createProject, listProjects, projectLogoUrl, updateProject, uploadProjectLogo } from './api';
import type { Project } from './types';
import { Button, Empty, Field, inputCls, Logo, Modal, useToast } from './ui';
import { supabase } from './supabase';
import { navigate } from './PlatformApp';
import { Building2, FolderPlus, LogOut, MapPin, Plus, Loader2 } from 'lucide-react';

export const DEFAULT_DISCIPLINES = ['ARQ', 'EST', 'HVAC', 'HID', 'SAN', 'ELE', 'ESP', 'PCI'];

export function TopBar({ session, children, brand, center }: { session: Session; children?: React.ReactNode; brand?: React.ReactNode; center?: React.ReactNode }) {
  const name = (session.user.user_metadata?.full_name as string) || session.user.email;
  return (
    <header className="h-14 bg-slate-950 text-white flex items-center justify-between px-4 gap-4 shrink-0 sticky top-0 z-[150] relative">
      <div className="flex items-center gap-4 min-w-0 z-10">
        {brand ?? (
          <button onClick={() => navigate({ page: 'home' })} title="Mis proyectos">
            <Logo dark />
          </button>
        )}
        {children}
      </div>
      {center && <div className="absolute inset-x-0 top-0 h-full flex items-center justify-center pointer-events-none px-[260px]">{center}</div>}
      <div className="flex items-center gap-3 text-xs z-10">
        <span className="hidden sm:inline text-slate-300 truncate max-w-[200px]">{name}</span>
        <button onClick={() => supabase.auth.signOut()} className="flex items-center gap-1 text-slate-300 hover:text-white" title="Cerrar sesión">
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}

export function ProjectsHome({ session }: { session: Session }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [open, setOpen] = useState(false);
  const toast = useToast();

  const load = () => listProjects().then(setProjects).catch(toast.err);
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      <TopBar session={session} />
      <main className="max-w-6xl w-full mx-auto p-6 flex-1">
        <div className="flex items-end justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Mis proyectos</h1>
            <p className="text-sm text-slate-500">Proyectos de coordinación donde participas.</p>
          </div>
          <Button onClick={() => setOpen(true)}>
            <Plus className="w-4 h-4" /> Nuevo proyecto
          </Button>
        </div>

        {projects === null ? (
          <div className="flex items-center gap-2 text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</div>
        ) : projects.length === 0 ? (
          <div className="bg-white rounded-xl border">
            <Empty icon={<FolderPlus className="w-12 h-12" />} title="Aún no tienes proyectos">
              Crea tu primer proyecto o pide al coordinador que te invite con tu correo ({session.user.email}).
            </Empty>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((p) => (
              <button
                key={p.id}
                onClick={() => navigate({ page: 'project', id: p.id, tab: 'resumen' })}
                className="text-left bg-white rounded-xl border border-slate-200 hover:border-blue-400 hover:shadow-md transition p-5 group"
              >
                <div className="flex items-start justify-between">
                  <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                    <Building2 className="w-5 h-5" />
                  </div>
                  {p.code && <span className="text-[11px] font-mono bg-slate-100 text-slate-600 rounded px-1.5 py-0.5">{p.code}</span>}
                </div>
                <div className="mt-3 font-bold text-slate-900 group-hover:text-blue-700">{p.name}</div>
                <div className="text-xs text-slate-500 mt-1">{p.client || 'Sin cliente'}</div>
                {p.location && (
                  <div className="text-xs text-slate-400 mt-1 flex items-center gap-1"><MapPin className="w-3 h-3" /> {p.location}</div>
                )}
                <div className="mt-3 flex flex-wrap gap-1">
                  {p.disciplines.map((d) => (
                    <span key={d} className="text-[10px] font-semibold bg-slate-50 border border-slate-200 text-slate-600 rounded px-1">{d}</span>
                  ))}
                </div>
              </button>
            ))}
          </div>
        )}
      </main>
      {open && (
        <ProjectForm
          onClose={() => setOpen(false)}
          onSaved={(p) => {
            setOpen(false);
            navigate({ page: 'project', id: p.id, tab: 'equipo' });
          }}
        />
      )}
      {toast.node}
    </div>
  );
}

export function ProjectForm({ initial, onClose, onSaved }: { initial?: Project; onClose: () => void; onSaved: (p: Project) => void }) {
  const [f, setF] = useState({
    name: initial?.name ?? '',
    code: initial?.code ?? '',
    client: initial?.client ?? '',
    location: initial?.location ?? '',
    description: initial?.description ?? '',
    disciplines: (initial?.disciplines ?? DEFAULT_DISCIPLINES).join(', '),
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [logo, setLogo] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  useEffect(() => {
    if (initial?.logo_path) projectLogoUrl(initial.logo_path).then(setLogoPreview);
  }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <Modal title={initial ? 'Editar proyecto' : 'Nuevo proyecto'} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr('');
          try {
            const payload = {
              name: f.name.trim(),
              code: f.code.trim() || null,
              client: f.client.trim() || null,
              location: f.location.trim() || null,
              description: f.description.trim() || null,
              disciplines: f.disciplines.split(',').map((d) => d.trim().toUpperCase()).filter(Boolean),
            };
            if (initial) {
              await updateProject(initial.id, payload);
              const logo_path = logo ? await uploadProjectLogo(initial.id, logo, initial.logo_path) : initial.logo_path;
              onSaved({ ...initial, ...payload, logo_path });
            } else {
              const p = await createProject(payload);
              const logo_path = logo ? await uploadProjectLogo(p.id, logo).catch(() => null) : null;
              onSaved({ ...p, logo_path });
            }
          } catch (e: any) {
            setErr(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Nombre del proyecto"><input className={inputCls} value={f.name} onChange={set('name')} required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Clave"><input className={inputCls} value={f.code} onChange={set('code')} placeholder="KOF-SU-0665" /></Field>
          <Field label="Cliente"><input className={inputCls} value={f.client} onChange={set('client')} /></Field>
        </div>
        <Field label="Logo de la empresa / cliente" hint="Aparece en el encabezado del proyecto (PNG o JPG, fondo transparente de preferencia).">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-lg border bg-slate-50 flex items-center justify-center overflow-hidden">
              {logoPreview ? <img src={logoPreview} alt="" className="max-w-full max-h-full object-contain" /> : <span className="text-[10px] text-slate-400">Sin logo</span>}
            </div>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="text-xs"
              onChange={(e) => {
                const fl = e.target.files?.[0];
                if (!fl) return;
                setLogo(fl);
                setLogoPreview(URL.createObjectURL(fl));
              }}
            />
          </div>
        </Field>
        <Field label="Ubicación"><input className={inputCls} value={f.location} onChange={set('location')} /></Field>
        <Field label="Disciplinas" hint="Separadas por coma. Se usan para clasificar interferencias y responsables.">
          <input className={inputCls} value={f.disciplines} onChange={set('disciplines')} />
        </Field>
        <Field label="Descripción"><textarea className={inputCls} rows={2} value={f.description} onChange={set('description')} /></Field>
        {err && <div className="text-sm text-red-600">{err}</div>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button loading={busy}>{initial ? 'Guardar' : 'Crear proyecto'}</Button>
        </div>
      </form>
    </Modal>
  );
}
