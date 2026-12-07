import React, { createContext, Suspense, useCallback, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { listMembers, listRounds, myRole, projectLogoUrl, uploadProjectLogo } from './api';
import type { Member, MemberRole, Project, Round } from './types';
import { supabase } from './supabase';
import { TopBar } from './ProjectsHome';
import { navigate } from './PlatformApp';
import { cx, useToast } from './ui';
import {
  LayoutDashboard,
  Layers,
  Search,
  ClipboardList,
  GitCompare,
  FileText,
  Users,
  Loader2,
  ChevronRight,
  Send,
  Star,
} from 'lucide-react';
import { ExtraordinariosBoard } from './ExtraordinariosBoard';
import { TransmittalPanel } from './TransmittalPanel';
import { TrackingPanel, ComparePanel } from './TrackingPanel';
import { ReportsPanel } from './ReportsPanel';
import { RoundsPanel } from './RoundsPanel';
import { AssignmentsBoard } from './AssignmentsBoard';
import { TeamPanel } from './TeamPanel';
import { DetectiveTab } from './DetectiveTab';


export interface ProjectCtx {
  project: Project;
  setProject: (p: Project) => void;
  session: Session;
  role: MemberRole | null;
  canCoordinate: boolean;
  canEdit: boolean;
  members: Member[];
  reloadMembers: () => Promise<void>;
  rounds: Round[];
  reloadRounds: () => Promise<void>;
  userName: string;
  toast: ReturnType<typeof useToast>;
  /** Aumenta cuando otro usuario (o Navisworks) cambia seguimiento o comentarios: las pestañas recargan en vivo. */
  live: number;
}

const Ctx = createContext<ProjectCtx | null>(null);
export const useProject = () => useContext(Ctx)!;

const TABS = [
  { id: 'rondas', label: 'Rondas', icon: Layers },
  { id: 'detective', label: 'Clash Detective', icon: Search },
  { id: 'extraordinarios', label: 'Extraordinarios', icon: Star },
  { id: 'comparar', label: 'Comparar versiones', icon: GitCompare },
  { id: 'asignaciones', label: 'Asignaciones', icon: ClipboardList },
  { id: 'resumen', label: 'Seguimiento', icon: LayoutDashboard },
  { id: 'reportes', label: 'Reportes', icon: FileText },
  { id: 'transmittal', label: 'Transmittal', icon: Send },
  { id: 'equipo', label: 'Equipo', icon: Users },
];
/** El Visualizador no tiene acceso a Seguimiento, Reportes ni Equipo. */
const VIEWER_HIDDEN = ['resumen', 'reportes', 'equipo'];

export function ProjectShell({ projectId, tab: rawTab, arg, session }: { projectId: string; tab: string; arg?: string; session: Session }) {
  // pestañas eliminadas (p. ej. Modelos), desconocidas o sin permiso → Rondas
  const [roleForTabs, setRoleForTabs] = useState<string | null>(null);
  const visibleTabs = TABS.filter((t) => !(roleForTabs === 'visualizador' && VIEWER_HIDDEN.includes(t.id)));
  const tab = visibleTabs.some((t) => t.id === rawTab) ? rawTab : 'rondas';
  const [project, setProject] = useState<Project | null>(null);
  const [role, setRole] = useState<MemberRole | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [error, setError] = useState('');
  const toast = useToast();

  const reloadRounds = useCallback(async () => setRounds(await listRounds(projectId)), [projectId]);
  const reloadMembers = useCallback(async () => setMembers(await listMembers(projectId)), [projectId]);
  const [live, setLive] = useState(0);
  // pestañas visitadas: se mantienen montadas para no recargar al regresar
  const [visited, setVisited] = useState<Set<string>>(() => new Set([tab]));
  useEffect(() => {
    setVisited((v) => (v.has(tab) ? v : new Set(v).add(tab)));
  }, [tab]);
  const lastDetectiveArg = React.useRef(arg);
  if (tab === 'detective') lastDetectiveArg.current = arg;
  const detectiveArg = tab === 'detective' ? arg : lastDetectiveArg.current;

  // En vivo: rondas publicadas desde Navisworks, comentarios y cambios de seguimiento de otros usuarios
  useEffect(() => {
    const me = session.user.id;
    let tRounds: ReturnType<typeof setTimeout> | undefined;
    let tLive: ReturnType<typeof setTimeout> | undefined;
    const bumpLive = () => {
      clearTimeout(tLive);
      tLive = setTimeout(() => setLive((v) => v + 1), 1500); // agrupa ráfagas (p. ej. una publicación completa)
    };
    const ch = supabase
      .channel(`proyecto-${projectId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rounds', filter: `project_id=eq.${projectId}` }, (p: any) => {
        clearTimeout(tRounds);
        tRounds = setTimeout(() => reloadRounds().catch(() => undefined), 1500);
        const r = p.new;
        if (p.eventType === 'INSERT' && r && r.created_by !== me && r.source === 'navisworks')
          toast.ok(`Nueva ronda R${r.number} «${r.name}» publicada desde Navisworks.`);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'clash_comments', filter: `project_id=eq.${projectId}` }, (p: any) => {
        const c = p.new;
        if (c && c.author_id !== me) toast.ok(`💬 ${c.author_name ?? 'Usuario'}: ${String(c.body ?? '').slice(0, 120)}`);
        bumpLive();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'clash_tracking', filter: `project_id=eq.${projectId}` }, (p: any) => {
        if (p.new?.updated_by !== me) bumpLive();
      })
      .subscribe();
    return () => {
      clearTimeout(tRounds);
      clearTimeout(tLive);
      supabase.removeChannel(ch);
    };
  }, [projectId, session.user.id]);

  useEffect(() => {
    (async () => {
      try {
        const { data, error: e } = await supabase.from('projects').select('*').eq('id', projectId).maybeSingle();
        if (e) throw e;
        if (!data) throw new Error('Proyecto no encontrado o sin acceso.');
        const r = (await myRole(projectId)) as MemberRole | null;
        setRole(r);
        setRoleForTabs(r);
        // rondas y equipo antes de mostrar las pestañas (así ninguna arranca sin ronda elegida)
        await Promise.all([reloadRounds(), reloadMembers()]);
        setProject(data as Project);
      } catch (e: any) {
        setError(e.message);
      }
    })();
  }, [projectId]);

  if (error)
    return (
      <div className="min-h-screen bg-slate-100">
        <TopBar session={session} showHub />
        <div className="p-10 text-center text-red-600">{error}</div>
      </div>
    );
  if (!project)
    return (
      <div className="min-h-screen flex items-center justify-center gap-2 text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin" /> Abriendo proyecto…
      </div>
    );

  const ctx: ProjectCtx = {
    project,
    setProject,
    session,
    role,
    canCoordinate: role === 'admin' || role === 'operativo',
    canEdit: role === 'admin' || role === 'operativo',
    members,
    reloadMembers,
    rounds,
    reloadRounds,
    userName: (session.user.user_metadata?.full_name as string) || session.user.email!.split('@')[0],
    toast,
    live,
  };

  return (
    <Ctx.Provider value={ctx}>
      <div className="min-h-screen bg-slate-100 flex flex-col">
        <TopBar
          showHub
          session={session}
          brand={<ProjectBrand project={project} canEdit={ctx.canCoordinate} onLogo={async (f) => {
            try {
              const logo_path = await uploadProjectLogo(project.id, f, project.logo_path);
              setProject({ ...project, logo_path });
              toast.ok('Logo actualizado.');
            } catch (e) {
              toast.err(e);
            }
          }} />}
          center={
            <div className="hidden md:flex items-baseline gap-3 min-w-0">
              {project.code && <span className="font-mono text-lg font-bold text-cyan-300 whitespace-nowrap">{project.code}</span>}
              <span className="text-xl font-bold text-white truncate">{project.name}</span>
            </div>
          }
        />
        <nav className="bg-white border-b border-slate-200 px-2 sm:px-4 flex gap-1 overflow-x-auto sticky top-14 z-[140]">
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              onClick={() => navigate({ page: 'project', id: projectId, tab: t.id })}
              className={cx(
                'flex items-center gap-1.5 px-3 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap transition',
                tab === t.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'
              )}
            >
              <t.icon className="w-4 h-4" /> {t.label}
            </button>
          ))}
        </nav>
        <main className="flex-1 min-h-0">
          {/* Las pestañas ya abiertas se conservan (ocultas): al volver no se descargan de nuevo
              el modelo ni la información. Los cambios de otros usuarios llegan por la actualización en vivo. */}
          {(
            [
              ['resumen', () => <TrackingPanel />],
              ['rondas', () => <RoundsPanel />],
              ['detective', () => <DetectiveTab arg={detectiveArg} />],
              ['asignaciones', () => <AssignmentsBoard />],
              ['comparar', () => <ComparePanel />],
              ['reportes', () => <ReportsPanel />],
              ['transmittal', () => <TransmittalPanel />],
              ['extraordinarios', () => <ExtraordinariosBoard />],
              ['equipo', () => <TeamPanel />],
            ] as [string, () => React.ReactNode][]
          ).map(([id, render]) =>
            visited.has(id) ? (
              <div key={id} className={tab === id ? 'contents' : 'hidden'}>
                {render()}
              </div>
            ) : null
          )}
        </main>
        {toast.node}
      </div>
    </Ctx.Provider>
  );
}

/** Encabezado izquierdo: logo y nombre de la empresa / cliente del proyecto (clic = Mis proyectos). */
function ProjectBrand({ project, canEdit, onLogo }: { project: Project; canEdit: boolean; onLogo: (f: File) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const inp = React.useRef<HTMLInputElement>(null);
  useEffect(() => {
    let alive = true;
    projectLogoUrl(project.logo_path).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [project.logo_path]);
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div className="relative group shrink-0">
        <button
          onClick={() => navigate({ page: 'home' })}
          title="Mis proyectos"
          className={cx('w-10 h-10 rounded-lg flex items-center justify-center overflow-hidden', url ? 'bg-white p-0.5' : 'bg-gradient-to-br from-blue-500 to-cyan-400 text-white font-black text-sm shadow')}
        >
          {url ? <img src={url} alt="" className="max-w-full max-h-full object-contain" /> : 'BL'}
        </button>
        {canEdit && (
          <>
            <input ref={inp} type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onLogo(f); }} />
            <button
              onClick={() => inp.current?.click()}
              className="absolute -bottom-1 -right-1 hidden group-hover:flex w-4 h-4 rounded-full bg-blue-600 text-[9px] text-white items-center justify-center shadow"
              title="Cambiar logo de la empresa / cliente"
            >
              ✎
            </button>
          </>
        )}
      </div>
      <button onClick={() => navigate({ page: 'home' })} className="leading-tight text-left min-w-0" title="Mis proyectos">
        <div className="font-extrabold text-sm tracking-tight text-white truncate max-w-[220px] uppercase">{project.client || 'BIM LOADING'}</div>
        <div className="text-[10px] font-medium uppercase tracking-widest text-cyan-300">Coordinación · Interferencias</div>
      </button>
    </div>
  );
}
