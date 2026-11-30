import React, { createContext, Suspense, useCallback, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { listMembers, listRounds, myRole } from './api';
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
  Cpu,
  Box,
  Users,
  Loader2,
  ChevronRight,
} from 'lucide-react';
import { TrackingPanel } from './TrackingPanel';
import { RoundsPanel } from './RoundsPanel';
import { AssignmentsBoard } from './AssignmentsBoard';
import { TeamPanel } from './TeamPanel';
import { DetectiveTab } from './DetectiveTab';
import { ModelsPanel } from './ModelsPanel';

const GeneratorPanel = React.lazy(() => import('./GeneratorPanel'));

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
}

const Ctx = createContext<ProjectCtx | null>(null);
export const useProject = () => useContext(Ctx)!;

const TABS = [
  { id: 'resumen', label: 'Seguimiento', icon: LayoutDashboard },
  { id: 'rondas', label: 'Rondas', icon: Layers },
  { id: 'detective', label: 'Clash Detective', icon: Search },
  { id: 'asignaciones', label: 'Asignaciones', icon: ClipboardList },
  { id: 'generar', label: 'Generar interferencias', icon: Cpu },
  { id: 'modelos', label: 'Modelos', icon: Box },
  { id: 'equipo', label: 'Equipo', icon: Users },
];

export function ProjectShell({ projectId, tab, arg, session }: { projectId: string; tab: string; arg?: string; session: Session }) {
  const [project, setProject] = useState<Project | null>(null);
  const [role, setRole] = useState<MemberRole | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [error, setError] = useState('');
  const toast = useToast();

  const reloadRounds = useCallback(async () => setRounds(await listRounds(projectId)), [projectId]);
  const reloadMembers = useCallback(async () => setMembers(await listMembers(projectId)), [projectId]);

  useEffect(() => {
    (async () => {
      try {
        const { data, error: e } = await supabase.from('projects').select('*').eq('id', projectId).maybeSingle();
        if (e) throw e;
        if (!data) throw new Error('Proyecto no encontrado o sin acceso.');
        setProject(data as Project);
        setRole((await myRole(projectId)) as MemberRole | null);
        await Promise.all([reloadRounds(), reloadMembers()]);
      } catch (e: any) {
        setError(e.message);
      }
    })();
  }, [projectId]);

  if (error)
    return (
      <div className="min-h-screen bg-slate-100">
        <TopBar session={session} />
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
    canCoordinate: role === 'admin' || role === 'coordinador',
    canEdit: role === 'admin' || role === 'coordinador' || role === 'disciplina',
    members,
    reloadMembers,
    rounds,
    reloadRounds,
    userName: (session.user.user_metadata?.full_name as string) || session.user.email!.split('@')[0],
    toast,
  };

  return (
    <Ctx.Provider value={ctx}>
      <div className="min-h-screen bg-slate-100 flex flex-col">
        <TopBar session={session}>
          <div className="hidden md:flex items-center gap-2 text-sm text-slate-300 min-w-0">
            <ChevronRight className="w-4 h-4 text-slate-500" />
            <span className="font-semibold text-white truncate">{project.name}</span>
            {project.code && <span className="font-mono text-xs text-slate-400">{project.code}</span>}
          </div>
        </TopBar>
        <nav className="bg-white border-b border-slate-200 px-2 sm:px-4 flex gap-1 overflow-x-auto sticky top-14 z-[140]">
          {TABS.map((t) => (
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
          {tab === 'resumen' && <TrackingPanel />}
          {tab === 'rondas' && <RoundsPanel />}
          {tab === 'detective' && <DetectiveTab arg={arg} />}
          {tab === 'asignaciones' && <AssignmentsBoard />}
          {tab === 'generar' && (
            <Suspense fallback={<div className="p-8 text-slate-500">Cargando motor 3D…</div>}>
              <GeneratorPanel />
            </Suspense>
          )}
          {tab === 'modelos' && <ModelsPanel />}
          {tab === 'equipo' && <TeamPanel />}
        </main>
        {toast.node}
      </div>
    </Ctx.Provider>
  );
}
