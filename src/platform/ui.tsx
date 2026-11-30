import React from 'react';
import { Loader2, X } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  loading,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'outline'; size?: 'sm' | 'md'; loading?: boolean }) {
  const v = {
    primary: 'bg-blue-600 hover:bg-blue-700 text-white border-blue-700',
    ghost: 'bg-transparent hover:bg-slate-100 text-slate-700 border-transparent',
    danger: 'bg-white hover:bg-red-50 text-red-600 border-red-200',
    outline: 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300',
  }[variant];
  const s = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-sm';
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx('inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed', v, s, className)}
    >
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      {children}
    </button>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
      {label}
      {children}
      {hint && <span className="font-normal text-slate-400">{hint}</span>}
    </label>
  );
}

export const inputCls =
  'w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-normal text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500';

export function Card({ title, icon, actions, children, className }: { title?: React.ReactNode; icon?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx('bg-white rounded-xl border border-slate-200 shadow-sm', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-100">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
            {icon}
            {title}
          </h3>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-[200] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4" onMouseDown={onClose}>
      <div
        className={cx('bg-white rounded-xl shadow-2xl w-full max-h-[90vh] overflow-auto', wide ? 'max-w-4xl' : 'max-w-lg')}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 sticky top-0 bg-white z-10">
          <h2 className="font-bold text-slate-800">{title}</h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-100" aria-label="Cerrar">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Stat({ label, value, sub, color }: { label: string; value: React.ReactNode; sub?: React.ReactNode; color?: string }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums" style={{ color: color ?? '#0f172a' }}>
        {value}
      </div>
      {sub && <div className="text-xs text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: React.ReactNode; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6 text-slate-500">
      <div className="mb-3 text-slate-300">{icon}</div>
      <div className="font-semibold text-slate-700">{title}</div>
      <div className="text-sm mt-1 max-w-md">{children}</div>
    </div>
  );
}

export function Toast({ kind, text, onClose }: { kind: 'ok' | 'err'; text: string; onClose: () => void }) {
  React.useEffect(() => {
    const t = setTimeout(onClose, kind === 'ok' ? 4000 : 9000);
    return () => clearTimeout(t);
  }, [onClose, kind]);
  return (
    <div
      className={cx(
        'fixed bottom-5 right-5 z-[300] max-w-md rounded-lg shadow-lg px-4 py-3 text-sm font-medium border',
        kind === 'ok' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-800 border-red-200'
      )}
    >
      {text}
    </div>
  );
}

export function Progress({ pct, label }: { pct: number; label?: string }) {
  return (
    <div className="w-full">
      {label && <div className="text-xs text-slate-600 mb-1">{label}</div>}
      <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
        <div className="h-full bg-blue-600 transition-all" style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} />
      </div>
    </div>
  );
}

export function Logo({ dark }: { dark?: boolean }) {
  return (
    <div className="flex items-center gap-2 select-none">
      <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-cyan-400 flex items-center justify-center text-white font-black text-sm shadow">
        BL
      </div>
      <div className="leading-tight">
        <div className={cx('font-extrabold text-sm tracking-tight', dark ? 'text-white' : 'text-slate-900')}>BIM LOADING</div>
        <div className={cx('text-[10px] font-medium uppercase tracking-widest', dark ? 'text-cyan-300' : 'text-blue-600')}>
          Coordinación · Interferencias
        </div>
      </div>
    </div>
  );
}

export function useToast() {
  const [toast, setToast] = React.useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const node = toast ? <Toast kind={toast.kind} text={toast.text} onClose={() => setToast(null)} /> : null;
  return {
    node,
    ok: (text: string) => setToast({ kind: 'ok', text }),
    err: (e: unknown) => setToast({ kind: 'err', text: e instanceof Error ? e.message : String(e) }),
  };
}
