import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { AuthScreen, PasswordUpdate } from './AuthScreen';
import { ProjectsHome } from './ProjectsHome';
import { ProjectShell } from './ProjectShell';
import { setCurrentUserName } from './session';
import { Loader2 } from 'lucide-react';
import { TransmittalPublic } from './TransmittalPublic';

export type Route = { page: 'home' } | { page: 'project'; id: string; tab: string; arg?: string };

function parseHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'p' && parts[1]) return { page: 'project', id: parts[1], tab: parts[2] || 'resumen', arg: parts[3] };
  return { page: 'home' };
}

export function navigate(r: Route) {
  window.location.hash = r.page === 'home' ? '#/' : `#/p/${r.id}/${r.tab}${r.arg ? '/' + encodeURIComponent(r.arg) : ''}`;
}

export default function PlatformApp() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  // enlace de invitación por correo: la persona crea su contraseña al entrar
  const [recovery, setRecovery] = useState(() => /type=(invite|recovery)/.test(window.location.hash));
  const [route, setRoute] = useState<Route>(parseHash());

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((evt, s) => {
      if (evt === 'PASSWORD_RECOVERY') setRecovery(true);
      setSession(s);
    });
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => {
      sub.subscription.unsubscribe();
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    const u = session.user;
    setCurrentUserName((u.user_metadata?.full_name as string) || u.email?.split('@')[0] || 'Usuario');
    supabase.rpc('claim_memberships').then(() => undefined);
    // limpia tokens de la URL tras confirmar correo
    if (window.location.hash.includes('access_token')) navigate({ page: 'home' });
  }, [session?.user?.id]);

  // enlace público de un transmittal: no requiere cuenta
  const tm = window.location.hash.match(/^#\/t\/([0-9a-f-]{36})/i);
  if (tm) return <TransmittalPublic token={tm[1]} />;

  if (session === undefined)
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-500 gap-2">
        <Loader2 className="w-5 h-5 animate-spin" /> Cargando…
      </div>
    );
  if (recovery) return <PasswordUpdate onDone={() => setRecovery(false)} />;
  if (!session) return <AuthScreen />;

  return route.page === 'project' ? (
    <ProjectShell key={route.id} projectId={route.id} tab={route.tab} arg={route.arg} session={session} />
  ) : (
    <ProjectsHome session={session} />
  );
}
