import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, Trash2 } from 'lucide-react';
import { Button, inputCls } from './ui';
import type { Project } from './types';

// sin caracteres que se confunden (0/O, 1/I/l)
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 5 }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join('');

/** Código de verificación dibujado con ruido (captcha visual). */
function Captcha({ code, onRefresh }: { code: string; onRefresh: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    const W = c.width,
      H = c.height;
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 7; i++) {
      ctx.strokeStyle = `hsla(${Math.random() * 360},55%,55%,0.55)`;
      ctx.lineWidth = 1 + Math.random() * 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.random() * W, Math.random() * H);
      ctx.bezierCurveTo(Math.random() * W, Math.random() * H, Math.random() * W, Math.random() * H, Math.random() * W, Math.random() * H);
      ctx.stroke();
    }
    code.split('').forEach((ch, i) => {
      ctx.save();
      ctx.translate(22 + i * 30, H / 2 + (Math.random() * 10 - 5));
      ctx.rotate((Math.random() - 0.5) * 0.7);
      ctx.font = `bold ${26 + Math.floor(Math.random() * 6)}px monospace`;
      ctx.fillStyle = `hsl(${Math.random() * 360},60%,32%)`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = `rgba(15,23,42,${Math.random() * 0.35})`;
      ctx.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5);
    }
  }, [code]);
  return (
    <div className="flex items-center gap-2">
      <canvas ref={ref} width={170} height={52} className="rounded border border-slate-300 select-none" aria-label="Código de verificación" />
      <button type="button" onClick={onRefresh} className="p-2 rounded hover:bg-slate-100 text-slate-500" title="Generar otro código">
        <RefreshCw className="w-4 h-4" />
      </button>
    </div>
  );
}

export function DeleteProjectModal({
  project,
  roundsCount,
  membersCount,
  onCancel,
  onConfirm,
}: {
  project: Project;
  roundsCount: number;
  membersCount: number;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState('');
  const [code, setCode] = useState(newCode);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const nameOk = name.trim() === project.name.trim();
  const codeOk = typed.trim().toUpperCase() === code;

  const confirm = async () => {
    if (!nameOk || !codeOk) {
      setErr(!nameOk ? 'El nombre no coincide.' : 'El código de verificación no coincide. Se generó uno nuevo.');
      if (!codeOk) {
        setCode(newCode());
        setTyped('');
      }
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await onConfirm();
    } catch (e: any) {
      setErr(e?.message ?? String(e));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[250] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4" onMouseDown={busy ? undefined : onCancel}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden" onMouseDown={(e) => e.stopPropagation()}>
        <div className="bg-red-600 text-white px-5 py-3 flex items-center gap-2">
          <AlertTriangle className="w-5 h-5" />
          <h3 className="font-bold">Eliminar proyecto</h3>
        </div>

        {step === 1 ? (
          <div className="p-5 flex flex-col gap-4 text-sm">
            <p className="text-slate-700">
              ¿Seguro que quieres eliminar <b>{project.name}</b>? Esta acción es <b className="text-red-600">permanente y no se puede deshacer</b>.
            </p>
            <ul className="text-xs text-slate-600 bg-red-50 border border-red-200 rounded-lg p-3 list-disc pl-5 flex flex-col gap-0.5">
              <li>{roundsCount} ronda(s) con sus interferencias, capturas y comentarios</li>
              <li>Seguimiento y asignaciones</li>
              <li>Modelos subidos a la nube</li>
              <li>{membersCount} integrante(s) del equipo perderán el acceso</li>
            </ul>
            <p className="text-xs text-slate-500">Si llegaste aquí por error, pulsa «Cancelar».</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onCancel}>Cancelar</Button>
              <Button variant="danger" onClick={() => setStep(2)}>Sí, continuar</Button>
            </div>
          </div>
        ) : (
          <div className="p-5 flex flex-col gap-4 text-sm">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-600">
                1 · Escribe el nombre del proyecto: <b className="text-slate-900 select-all">{project.name}</b>
              </span>
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </label>
            <div className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-slate-600">2 · Verificación: escribe el código que ves en la imagen</span>
              <Captcha code={code} onRefresh={() => { setCode(newCode()); setTyped(''); }} />
              <input className={inputCls + ' uppercase tracking-widest font-mono'} value={typed} maxLength={5} onChange={(e) => setTyped(e.target.value)} placeholder="Código" />
            </div>
            {err && <p className="text-xs text-red-600">{err}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onCancel} disabled={busy}>Cancelar</Button>
              <Button variant="danger" onClick={confirm} loading={busy} disabled={!name || typed.length < 5}>
                <Trash2 className="w-4 h-4" /> Eliminar definitivamente
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
