import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { createProject, listProjects, projectLogoUrl, updateProject, uploadProjectLogo } from './api';
import type { Project } from './types';
import { Button, Empty, Field, inputCls, Logo, Modal, useToast } from './ui';
import { supabase } from './supabase';
import { navigate } from './PlatformApp';
import { LayoutGrid, ArrowDown, ArrowUp, ArrowUpDown, Building2, Construction, Factory, Filter, FolderPlus, Hospital, House, Layers3, Loader2, LogOut, MapPin, MoreVertical, Plus, Rows2, Rows3, Rows4, Search, Settings, Shapes, Store, Warehouse } from 'lucide-react';
import { ProjectsMap, WeatherCard } from './HomeWidgets';
import { geocode } from './geo';

export const DEFAULT_DISCIPLINES = ['ARQ', 'EST', 'HVAC', 'HID', 'SAN', 'ELE', 'ESP', 'PCI'];

export function TopBar({ session, children, brand, center, showHub }: { session: Session; children?: React.ReactNode; brand?: React.ReactNode; center?: React.ReactNode; showHub?: boolean }) {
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
        {showHub && (
          <button
            onClick={() => navigate({ page: 'home' })}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold"
            title="Ir al hub de proyectos (solo los proyectos donde estás registrado)"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-cyan-300" /> Mis proyectos
          </button>
        )}
        <span className="hidden sm:inline text-slate-300 truncate max-w-[200px]">{name}</span>
        <button onClick={() => supabase.auth.signOut()} className="flex items-center gap-1 text-slate-300 hover:text-white" title="Cerrar sesión">
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}

export const PROJECT_TYPES: { id: string; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'logistica', label: 'Logística / CEDI', icon: Warehouse },
  { id: 'industrial', label: 'Industrial', icon: Factory },
  { id: 'edificacion', label: 'Edificación', icon: Building2 },
  { id: 'comercial', label: 'Comercial', icon: Store },
  { id: 'residencial', label: 'Residencial', icon: House },
  { id: 'salud', label: 'Salud', icon: Hospital },
  { id: 'infraestructura', label: 'Infraestructura', icon: Construction },
  { id: 'otro', label: 'Otro', icon: Shapes },
];
export const typeOf = (id?: string | null) => PROJECT_TYPES.find((t) => t.id === id) ?? null;

type ColId = 'tipo' | 'nombre' | 'numero' | 'acceso' | 'centro' | 'creado';
const COLS: { id: ColId; label: string }[] = [
  { id: 'tipo', label: 'Tipo' },
  { id: 'nombre', label: 'Nombre' },
  { id: 'numero', label: 'Número' },
  { id: 'acceso', label: 'Acceso por defecto' },
  { id: 'centro', label: 'Centro' },
  { id: 'creado', label: 'Creado el' },
];
type Density = 'compacta' | 'normal' | 'amplia';
const PREFS_KEY = 'bl-hub-tabla';
function loadPrefs(): { cols: ColId[]; density: Density } {
  try {
    const j = JSON.parse(localStorage.getItem(PREFS_KEY) || '');
    if (Array.isArray(j.cols)) return { cols: j.cols, density: j.density ?? 'normal' };
  } catch {
    /* sin preferencias */
  }
  return { cols: COLS.map((c) => c.id), density: 'normal' };
}
function savePrefs(p: { cols: ColId[]; density: Density }) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* navegador sin almacenamiento */
  }
}
const fmtDate = (d: string) => new Date(d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });

export function ProjectsHome({ session }: { session: Session }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [fType, setFType] = useState('');
  const [fCenter, setFCenter] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [showCols, setShowCols] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [sort, setSort] = useState<{ k: 'nombre' | 'creado'; dir: 1 | -1 }>({ k: 'creado', dir: -1 });
  const [prefs, setPrefs] = useState(loadPrefs);
  const toast = useToast();
  const name = ((session.user.user_metadata?.full_name as string) || session.user.email || '').split('@')[0];

  const load = () =>
    listProjects()
      .then((l) => {
        setProjects(l);
        setSelected((s) => s ?? l.find((p) => p.lat != null)?.id ?? l[0]?.id ?? null);
      })
      .catch(toast.err);
  useEffect(() => {
    load();
  }, []);
  // proyectos con dirección pero sin ubicación: se buscan y se guardan (si el usuario puede editar)
  const geoTried = React.useRef(new Set<string>());
  useEffect(() => {
    const pend = (projects ?? []).filter((p) => p.address && (p.lat == null || p.lng == null) && !geoTried.current.has(p.id));
    if (!pend.length) return;
    (async () => {
      for (const p of pend) {
        geoTried.current.add(p.id);
        const g = await geocode(p.address!).catch(() => null);
        if (!g) continue;
        setProjects((l) => (l ?? []).map((x) => (x.id === p.id ? { ...x, lat: g.lat, lng: g.lng } : x)));
        setSelected((s) => s ?? p.id);
        updateProject(p.id, { lat: g.lat, lng: g.lng }).catch(() => undefined);
        await new Promise((r) => setTimeout(r, 1100));
      }
    })();
  }, [projects]);
  useEffect(() => {
    const close = () => {
      setMenu(null);
      setShowCols(false);
      setShowFilter(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);
  const setP = (p: typeof prefs) => {
    setPrefs(p);
    savePrefs(p);
  };
  const vis = (c: ColId) => prefs.cols.includes(c);
  const pad = prefs.density === 'compacta' ? 'py-1' : prefs.density === 'amplia' ? 'py-3.5' : 'py-2.5';

  const centers = [...new Set((projects ?? []).map((p) => p.center).filter(Boolean) as string[])].sort();
  const rows = (projects ?? [])
    .filter((p) => !fType || p.project_type === fType)
    .filter((p) => !fCenter || p.center === fCenter)
    .filter((p) => {
      const t = q.trim().toLowerCase();
      return !t || [p.name, p.code, p.client, p.center, p.address].some((v) => v?.toLowerCase().includes(t));
    })
    .sort((a, b) => (sort.k === 'nombre' ? a.name.localeCompare(b.name, 'es') : a.created_at.localeCompare(b.created_at)) * sort.dir);
  const sel = projects?.find((p) => p.id === selected) ?? null;
  const openProject = (p: Project) => navigate({ page: 'project', id: p.id, tab: 'resumen' });
  const th = 'text-left text-[11px] font-semibold text-slate-600 px-3 py-2 whitespace-nowrap';
  const td = `px-3 ${pad} whitespace-nowrap`;

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      <TopBar session={session} />
      <main className="w-full max-w-[1500px] mx-auto p-5 flex-1 flex flex-col gap-5">
        <div className="bg-white rounded-lg border px-5 py-4">
          <h1 className="text-2xl text-slate-800">Le damos la bienvenida{name ? ', ' : ''}<b className="font-semibold">{name}</b></h1>
          <p className="text-base text-slate-500 mt-1">¿Qué desea hacer hoy?</p>
        </div>

        <div>
          <h2 className="text-xl font-bold text-slate-900">Mis proyectos</h2>
          <p className="text-sm text-slate-500">Proyectos de coordinación donde participas.</p>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_480px] gap-5 items-start">
          {/* tabla */}
          <div className="bg-white rounded-lg border">
            <div className="flex items-center gap-2 p-3 border-b">
              <Button onClick={() => setOpen(true)}><Plus className="w-4 h-4" /> Crear proyecto</Button>
              <div className="ml-auto relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar proyectos por nombre o número" className="border rounded-md pl-8 pr-2 py-1.5 text-xs w-64 outline-none focus:border-blue-500" />
              </div>
              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => { setMenu(null); setShowCols(false); setShowFilter(!showFilter); }} className={`p-1.5 rounded border ${fType || fCenter ? 'border-blue-500 text-blue-600 bg-blue-50' : 'text-slate-500 hover:bg-slate-50'}`} title="Filtrar">
                  <Filter className="w-4 h-4" />
                </button>
                {showFilter && (
                  <div className="absolute right-0 mt-1 w-60 bg-white rounded-lg shadow-xl border p-3 z-30 flex flex-col gap-2 text-xs">
                    <label className="flex flex-col gap-1">Tipo
                      <select className={inputCls} value={fType} onChange={(e) => setFType(e.target.value)}>
                        <option value="">Todos</option>
                        {PROJECT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">Centro
                      <select className={inputCls} value={fCenter} onChange={(e) => setFCenter(e.target.value)}>
                        <option value="">Todos</option>
                        {centers.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </label>
                    <button onClick={() => { setFType(''); setFCenter(''); }} className="text-blue-600 text-left">Quitar filtros</button>
                  </div>
                )}
              </div>
            </div>

            {projects === null ? (
              <div className="flex items-center gap-2 text-slate-500 p-6"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</div>
            ) : projects.length === 0 ? (
              <Empty icon={<FolderPlus className="w-12 h-12" />} title="Aún no tienes proyectos">
                Crea tu primer proyecto o pide al coordinador que te invite con tu correo ({session.user.email}).
              </Empty>
            ) : (
              <div>
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b">
                    <tr>
                      {vis('tipo') && <th className={th + ' w-12'}>Tipo</th>}
                      {vis('nombre') && (
                        <th className={th}>
                          <button className="flex items-center gap-1" onClick={() => setSort({ k: 'nombre', dir: sort.k === 'nombre' ? (-sort.dir as 1 | -1) : 1 })}>
                            Nombre {sort.k === 'nombre' ? (sort.dir === 1 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 text-slate-400" />}
                          </button>
                        </th>
                      )}
                      {vis('numero') && <th className={th}>Número</th>}
                      {vis('acceso') && <th className={th}>Acceso por defecto</th>}
                      {vis('centro') && <th className={th}>Centro</th>}
                      {vis('creado') && (
                        <th className={th}>
                          <button className="flex items-center gap-1" onClick={() => setSort({ k: 'creado', dir: sort.k === 'creado' ? (-sort.dir as 1 | -1) : -1 })}>
                            Creado el {sort.k === 'creado' ? (sort.dir === 1 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 text-slate-400" />}
                          </button>
                        </th>
                      )}
                      <th className={th + ' w-10 text-right'}>
                        <div className="relative inline-block" onClick={(e) => e.stopPropagation()}>
                          <button onClick={() => { setMenu(null); setShowFilter(false); setShowCols(!showCols); }} className="p-1 rounded hover:bg-slate-200" title="Columnas y densidad"><Settings className="w-4 h-4 text-slate-600" /></button>
                          {showCols && (
                            <div className="absolute right-0 mt-1 w-60 bg-white rounded-lg shadow-xl border py-2 z-30 text-left font-normal text-sm text-slate-700">
                              {COLS.map((c) => (
                                <label key={c.id} className="flex items-center gap-3 px-4 py-1.5 hover:bg-slate-50 cursor-pointer">
                                  <input type="checkbox" className="w-4 h-4 accent-blue-600" checked={vis(c.id)} disabled={c.id === 'nombre'}
                                    onChange={() => setP({ ...prefs, cols: vis(c.id) ? prefs.cols.filter((x) => x !== c.id) : [...prefs.cols, c.id] })} />
                                  {c.label}
                                </label>
                              ))}
                              <div className="border-t mt-2 pt-2 px-4 flex items-center justify-between">
                                <span className="font-semibold text-xs">Densidad</span>
                                <div className="flex gap-1">
                                  {(['compacta', 'normal', 'amplia'] as Density[]).map((d) => (
                                    <button key={d} onClick={() => setP({ ...prefs, density: d })} title={d} className={`p-1 rounded ${prefs.density === d ? 'text-blue-600 bg-blue-50' : 'text-slate-500 hover:bg-slate-100'}`}>
                                      {d === 'compacta' ? <Rows4 className="w-4 h-4" /> : d === 'normal' ? <Rows3 className="w-4 h-4" /> : <Rows2 className="w-4 h-4" />}
                                    </button>
                                  ))}
                                </div>
                              </div>
                              <button onClick={() => setP({ cols: COLS.map((c) => c.id), density: 'normal' })} className="text-blue-600 text-xs px-4 pt-2 mt-1 border-t w-full text-left">Restablecer todos</button>
                            </div>
                          )}
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => {
                      const T = typeOf(p.project_type);
                      const Icon = T?.icon ?? Building2;
                      return (
                        <tr key={p.id} onClick={() => setSelected(p.id)} className={`border-b last:border-0 cursor-pointer ${selected === p.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'}`}>
                          {vis('tipo') && <td className={td} title={T?.label ?? 'Sin tipo'}><Icon className="w-4 h-4 text-slate-700" /></td>}
                          {vis('nombre') && (
                            <td className={td}>
                              <div className="flex items-center gap-2">
                                <span className="w-5 h-5 rounded bg-slate-100 flex items-center justify-center shrink-0"><Building2 className="w-3 h-3 text-slate-400" /></span>
                                <div className="min-w-0">
                                  <button onClick={(e) => { e.stopPropagation(); openProject(p); }} className="font-medium text-slate-800 hover:text-blue-700 hover:underline text-left">{p.name}</button>
                                  {p.address && prefs.density !== 'compacta' && <div className="text-[10px] text-slate-400 truncate max-w-[260px]" title={p.address}>{p.address}</div>}
                                </div>
                              </div>
                            </td>
                          )}
                          {vis('numero') && <td className={td + ' text-slate-600'}>{p.code || '—'}</td>}
                          {vis('acceso') && (
                            <td className={td}>
                              <button onClick={(e) => { e.stopPropagation(); openProject(p); }} className="flex items-center gap-2 hover:underline">
                                <span className="w-6 h-6 rounded bg-sky-100 text-sky-700 flex items-center justify-center"><Layers3 className="w-3.5 h-3.5" /></span>
                                Coordinación BIM
                              </button>
                            </td>
                          )}
                          {vis('centro') && <td className={td + ' text-slate-600'}>{p.center || p.client || '—'}</td>}
                          {vis('creado') && <td className={td + ' text-slate-600'}>{fmtDate(p.created_at)}</td>}
                          <td className={td + ' text-right'}>
                            <div className="relative inline-block" onClick={(e) => e.stopPropagation()}>
                              <button onClick={() => { setShowCols(false); setShowFilter(false); setMenu(menu === p.id ? null : p.id); }} className="p-1 rounded hover:bg-slate-200"><MoreVertical className="w-4 h-4 text-slate-500" /></button>
                              {menu === p.id && (
                                <div className="absolute right-0 top-full mt-1 w-56 flex flex-col bg-white rounded-lg shadow-xl border py-1 z-40 text-left whitespace-nowrap text-xs">
                                  <button onClick={() => openProject(p)} className="block w-full text-left px-3 py-2 hover:bg-slate-50">Abrir proyecto</button>
                                  <button onClick={() => { setMenu(null); setEditing(p); }} className="block w-full text-left px-3 py-2 hover:bg-slate-50 border-t">Editar datos y ubicación</button>
                                  {p.lat != null && <button onClick={() => { setMenu(null); setSelected(p.id); }} className="block w-full text-left px-3 py-2 hover:bg-slate-50 border-t">Ver en el mapa</button>}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {!rows.length && (
                      <tr><td colSpan={8} className="text-center text-slate-400 py-8">Ningún proyecto coincide con la búsqueda.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* mapa + clima */}
          <div className="flex flex-col gap-4">
            <ProjectsMap projects={projects ?? []} selected={selected} onSelect={setSelected} />
            <WeatherCard project={sel} />
          </div>
        </div>
      </main>
      {(open || editing) && (
        <ProjectForm
          initial={editing ?? undefined}
          onClose={() => { setOpen(false); setEditing(null); }}
          onSaved={(p) => {
            if (editing) {
              setEditing(null);
              setProjects((l) => (l ?? []).map((x) => (x.id === p.id ? p : x)));
              setSelected(p.id);
              return;
            }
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
    project_type: initial?.project_type ?? '',
    center: initial?.center ?? '',
    address: initial?.address ?? '',
  });
  const [geo, setGeo] = useState<{ lat: number; lng: number; label: string } | null>(
    initial?.lat != null && initial?.lng != null ? { lat: initial.lat, lng: initial.lng, label: initial.address ?? '' } : null
  );
  const [geoAddr, setGeoAddr] = useState(initial?.address ?? '');
  const [locating, setLocating] = useState(false);
  const [geoMsg, setGeoMsg] = useState('');
  const locate = async () => {
    setLocating(true);
    setGeoMsg('');
    try {
      const r = await geocode(f.address);
      if (!r) setGeoMsg('No se encontró la dirección. Escribe «colonia, ciudad, estado» o pega las coordenadas / el enlace de Google Maps del sitio.');
      setGeo(r);
      setGeoAddr(f.address);
      return r;
    } catch (e: any) {
      setGeoMsg(e.message);
      return null;
    } finally {
      setLocating(false);
    }
  };
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [logo, setLogo] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  useEffect(() => {
    if (initial?.logo_path) projectLogoUrl(initial.logo_path).then(setLogoPreview);
  }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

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
              project_type: f.project_type || null,
              center: f.center.trim() || null,
              address: f.address.trim() || null,
              lat: null as number | null,
              lng: null as number | null,
            };
            // ubicación en el mapa: se busca la dirección si cambió y no se ubicó con el botón
            let g = geo;
            if (payload.address && (geoAddr !== f.address || !g)) g = await locate();
            if (payload.address && g) {
              payload.lat = g.lat;
              payload.lng = g.lng;
            }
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
        {initial && <NavisLink id={initial.id} />}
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
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tipo">
            <select className={inputCls} value={f.project_type} onChange={set('project_type')}>
              <option value="">Sin tipo</option>
              {PROJECT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Centro"><input className={inputCls} value={f.center} onChange={set('center')} placeholder="Proyectos Ingeniería KOF" /></Field>
        </div>
        <Field label="Dirección del proyecto" hint="Se ubica en el mapa de «Mis proyectos» y muestra el clima del emplazamiento. Si no la encuentra, pega las coordenadas (19.3953, -99.1865) o el enlace de Google Maps del sitio.">
          <div className="flex gap-2">
            <input className={inputCls} value={f.address} onChange={set('address')} placeholder="Calle y número, colonia, ciudad, estado" />
            <Button type="button" variant="outline" loading={locating} onClick={locate} disabled={!f.address.trim()}><MapPin className="w-4 h-4" /> Ubicar</Button>
          </div>
          {geo && geoAddr === f.address && f.address && (
            <div className="text-[11px] text-emerald-700 mt-1">✓ Ubicado: {geo.label} ({geo.lat.toFixed(5)}, {geo.lng.toFixed(5)})</div>
          )}
          {geoMsg && <div className="text-[11px] text-amber-700 mt-1">{geoMsg}</div>}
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

/** Enlace del proyecto para vincularlo desde Navisworks (botón «Plataforma» › Vincular proyecto). */
function NavisLink({ id }: { id: string }) {
  const url = `https://coordinacion.bimloading.com/#/p/${id}`;
  const [ok, setOk] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); } catch { const t = document.createElement('textarea'); t.value = url; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
    setOk(true);
    setTimeout(() => setOk(false), 1800);
  };
  return (
    <Field label="Enlace para Navisworks" hint="En Navisworks: pestaña BIM Loading › Plataforma › Vincular proyecto. Elige el proyecto de la lista o pega este enlace.">
      <div className="flex gap-2">
        <input className={inputCls + ' font-mono text-xs bg-slate-50'} value={url} readOnly onFocus={(e) => e.currentTarget.select()} />
        <Button type="button" variant="outline" onClick={copy}>{ok ? '✓ Copiado' : 'Copiar'}</Button>
      </div>
    </Field>
  );
}
