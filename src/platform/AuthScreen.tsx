import React, { useState } from 'react';
import { supabase } from './supabase';
import { Button, Field, inputCls, Logo } from './ui';
import { GitCompare, LineChart, Users, Boxes } from 'lucide-react';

export function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const redirect = window.location.origin + window.location.pathname;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: name }, emailRedirectTo: redirect },
        });
        if (error) throw error;
        if (!data.session) setMsg({ ok: true, text: 'Cuenta creada. Revisa tu correo y confirma tu cuenta para entrar.' });
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirect });
        if (error) throw error;
        setMsg({ ok: true, text: 'Te enviamos un correo para restablecer la contraseña.' });
      }
    } catch (err: any) {
      const t = String(err?.message ?? err);
      setMsg({
        ok: false,
        text: t.includes('Invalid login')
          ? 'Correo o contraseña incorrectos.'
          : t.includes('Email not confirmed')
          ? 'Confirma tu correo antes de entrar.'
          : t.includes('Failed to fetch')
          ? 'No se pudo conectar con el servidor. Revisa tu conexión a internet.'
          : t.includes('already registered')
          ? 'Ese correo ya tiene cuenta. Inicia sesión o recupera tu contraseña.'
          : t,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-slate-950">
      <div className="hidden lg:flex flex-col justify-between p-12 bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 text-white relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: 'linear-gradient(#fff 1px,transparent 1px),linear-gradient(90deg,#fff 1px,transparent 1px)', backgroundSize: '40px 40px' }}
        />
        <Logo dark />
        <div className="relative">
          <h1 className="text-4xl font-extrabold leading-tight">
            Plataforma de coordinación
            <br />
            <span className="text-cyan-300">y detección de interferencias</span>
          </h1>
          <p className="mt-4 text-slate-300 max-w-md">
            Genera, compara y da seguimiento a las interferencias de tus proyectos multidisciplinarios, ronda tras ronda.
          </p>
          <ul className="mt-8 grid grid-cols-2 gap-4 text-sm text-slate-200 max-w-lg">
            <li className="flex items-center gap-2"><Boxes className="w-4 h-4 text-cyan-300" /> Detección en web IFC / GLB</li>
            <li className="flex items-center gap-2"><GitCompare className="w-4 h-4 text-cyan-300" /> Comparación entre rondas</li>
            <li className="flex items-center gap-2"><LineChart className="w-4 h-4 text-cyan-300" /> Curvas de seguimiento</li>
            <li className="flex items-center gap-2"><Users className="w-4 h-4 text-cyan-300" /> Responsables y fechas</li>
          </ul>
        </div>
        <div className="relative text-xs text-slate-400">www.bimloading.com</div>
      </div>

      <div className="flex items-center justify-center p-6 bg-slate-50">
        <form onSubmit={submit} className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 p-7 flex flex-col gap-4">
          <div className="lg:hidden mb-2"><Logo /></div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {mode === 'login' ? 'Iniciar sesión' : mode === 'signup' ? 'Crear cuenta' : 'Recuperar contraseña'}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              {mode === 'signup' ? 'Usa el correo con el que te invitaron al proyecto.' : 'Accede a tus proyectos de coordinación.'}
            </p>
          </div>
          {mode === 'signup' && (
            <Field label="Nombre completo">
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
          )}
          <Field label="Correo electrónico">
            <input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </Field>
          {mode !== 'reset' && (
            <Field label="Contraseña" hint={mode === 'signup' ? 'Mínimo 6 caracteres' : undefined}>
              <input className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            </Field>
          )}
          {msg && <div className={`text-sm rounded-md px-3 py-2 ${msg.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</div>}
          <Button type="submit" loading={busy} className="w-full">
            {mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Crear cuenta' : 'Enviar correo'}
          </Button>
          <div className="flex justify-between text-xs">
            {mode !== 'login' ? (
              <button type="button" className="text-blue-600 font-semibold" onClick={() => setMode('login')}>Ya tengo cuenta</button>
            ) : (
              <button type="button" className="text-blue-600 font-semibold" onClick={() => setMode('signup')}>Crear cuenta nueva</button>
            )}
            {mode === 'login' && (
              <button type="button" className="text-slate-500" onClick={() => setMode('reset')}>¿Olvidaste tu contraseña?</button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

export function PasswordUpdate({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
      <form
        className="w-full max-w-sm bg-white rounded-2xl shadow-xl border p-7 flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const { error } = await supabase.auth.updateUser({ password: pw });
          setBusy(false);
          if (error) setErr(error.message);
          else onDone();
        }}
      >
        <Logo />
        <h2 className="text-lg font-bold">Nueva contraseña</h2>
        <input className={inputCls} type="password" minLength={6} required value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <div className="text-sm text-red-600">{err}</div>}
        <Button loading={busy}>Guardar</Button>
      </form>
    </div>
  );
}
