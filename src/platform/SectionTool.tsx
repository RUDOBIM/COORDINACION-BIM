import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ChevronDown, Scissors, Crosshair, Box as BoxIcon, RotateCcw } from 'lucide-react';

/** Ejes en la escena (Y arriba) con su nombre en coordenadas de Navisworks. */
const AXES = [
  { i: 0, label: 'X · Este–Oeste' },
  { i: 2, label: 'Y · Norte–Sur' },
  { i: 1, label: 'Z · Altura' },
] as const;

export type SectionMode = 'off' | 'planos' | 'caja';
export interface SectionState {
  mode: SectionMode;
  planes: { on: boolean; t: number; flip: boolean }[]; // por eje de escena 0..2, t = 0..1 dentro del modelo
  box: { min: [number, number, number]; max: [number, number, number] } | null; // coordenadas de escena
  auto: boolean; // caja automática en el clash seleccionado
  margin: number; // m alrededor del elemento más pequeño
}
export const SECTION_INITIAL: SectionState = {
  mode: 'off',
  planes: [0, 1, 2].map((i) => ({ on: i === 1, t: 0.5, flip: false })),
  box: null,
  auto: false,
  margin: 0.5,
};

const comp = (v: THREE.Vector3, i: number) => (i === 0 ? v.x : i === 1 ? v.y : v.z);
const unit = (i: number, s = 1) => new THREE.Vector3(i === 0 ? s : 0, i === 1 ? s : 0, i === 2 ? s : 0);

/** Planos de corte y caja auxiliar a partir del estado de la herramienta. */
export function sectionPlanes(sec: SectionState, model: THREE.Box3): { planes: THREE.Plane[]; helper: THREE.Box3 | null } {
  if (sec.mode === 'planos' && !model.isEmpty()) {
    const planes: THREE.Plane[] = [];
    sec.planes.forEach((p, i) => {
      if (!p.on) return;
      const lo = comp(model.min, i), hi = comp(model.max, i);
      const pos = lo + p.t * (hi - lo);
      // sin invertir: se conserva lo que está por debajo / antes del plano
      planes.push(p.flip ? new THREE.Plane(unit(i, 1), -pos) : new THREE.Plane(unit(i, -1), pos));
    });
    return { planes, helper: null };
  }
  if (sec.mode === 'caja' && sec.box) {
    const { min, max } = sec.box;
    const planes = [0, 1, 2].flatMap((i) => [new THREE.Plane(unit(i, 1), -min[i]), new THREE.Plane(unit(i, -1), max[i])]);
    return { planes, helper: new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)) };
  }
  return { planes: [], helper: null };
}

const btnSeg = 'flex items-center gap-1 rounded px-2.5 py-1 border font-semibold transition';

/** Botón + panel desplegable de la herramienta de sección. */
export function SectionTool({
  sec,
  setSec,
  modelBox,
  compact,
  clashSelected,
}: {
  sec: SectionState;
  setSec: (s: SectionState) => void;
  modelBox: () => THREE.Box3;
  compact?: boolean;
  clashSelected: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [mb, setMb] = useState<THREE.Box3>(new THREE.Box3());
  useEffect(() => {
    if (!open) return;
    setMb(modelBox());
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const empty = mb.isEmpty();
  const fullBox = (): SectionState['box'] => (empty ? null : { min: mb.min.toArray() as any, max: mb.max.toArray() as any });
  const setMode = (m: SectionMode) => setSec({ ...sec, mode: m, box: m === 'caja' && !sec.box ? fullBox() : sec.box });
  const on = sec.mode !== 'off';
  const range = (i: number) => {
    const lo = comp(mb.min, i), hi = comp(mb.max, i);
    const pad = (hi - lo) * 0.05 || 1;
    return { lo: lo - pad, hi: hi + pad, step: Math.max((hi - lo) / 400, 0.005) };
  };
  const setBox = (i: number, which: 'min' | 'max', v: number) => {
    if (!sec.box) return;
    const b = { min: [...sec.box.min] as [number, number, number], max: [...sec.box.max] as [number, number, number] };
    b[which][i] = v;
    if (b.min[i] > b.max[i] - 0.01) which === 'min' ? (b.min[i] = b.max[i] - 0.01) : (b.max[i] = b.min[i] + 0.01);
    setSec({ ...sec, auto: false, box: b });
  };
  const tab = (m: SectionMode, label: string) => (
    <button onClick={() => setMode(m)} className={`flex-1 py-1 rounded font-semibold ${sec.mode === m ? 'bg-orange-500 text-white' : 'text-slate-300 hover:bg-slate-800'}`}>{label}</button>
  );

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className={`${btnSeg} ${on ? 'bg-orange-500 text-white border-orange-400' : 'border-slate-500 text-white hover:bg-slate-700'}`}
        title="Sección del modelo: por planos o por caja ajustable (y caja automática en el clash)"
      >
        <Scissors className="w-3.5 h-3.5" /> {compact ? 'Sección' : 'Sección'}
        <ChevronDown className={`w-3.5 h-3.5 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-1 w-[340px] bg-slate-900 border border-slate-700 rounded-lg shadow-2xl z-50 text-[11px] text-slate-200 p-3 flex flex-col gap-3">
          <div className="flex gap-1 bg-slate-950 rounded p-0.5">
            {tab('off', 'Desactivada')}
            {tab('planos', 'Planos')}
            {tab('caja', 'Caja')}
          </div>
          {empty && <div className="text-amber-300">Carga los modelos para usar la sección.</div>}

          {sec.mode === 'planos' && !empty && (
            <div className="flex flex-col gap-2.5">
              {AXES.map(({ i, label }) => {
                const p = sec.planes[i];
                const upd = (q: Partial<typeof p>) => setSec({ ...sec, planes: sec.planes.map((x, j) => (j === i ? { ...x, ...q } : x)) });
                const r = range(i);
                const val = comp(mb.min, i) + p.t * (comp(mb.max, i) - comp(mb.min, i));
                return (
                  <div key={i} className={`flex flex-col gap-1 ${p.on ? '' : 'opacity-50'}`}>
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1.5 font-semibold flex-1"><input type="checkbox" checked={p.on} onChange={(e) => upd({ on: e.target.checked })} /> {label}</label>
                      <span className="font-mono text-slate-400">{(i === 2 ? -val : val).toFixed(2)} m</span>
                      <button onClick={() => upd({ flip: !p.flip })} disabled={!p.on} className="px-1.5 py-0.5 rounded border border-slate-600 hover:bg-slate-800" title="Invertir el lado que se conserva">Invertir</button>
                    </div>
                    <input type="range" min={0} max={1} step={0.002} value={p.t} disabled={!p.on} onChange={(e) => upd({ t: +e.target.value })} className="w-full accent-orange-500" />
                  </div>
                );
              })}
            </div>
          )}

          {sec.mode === 'caja' && !empty && sec.box && (
            <div className="flex flex-col gap-2.5">
              {AXES.map(({ i, label }) => {
                const r = range(i);
                return (
                  <div key={i} className="flex flex-col gap-0.5">
                    <span className="font-semibold">{label}</span>
                    <div className="grid grid-cols-[34px_1fr] items-center gap-x-2">
                      <span className="text-slate-400">mín.</span>
                      <input type="range" min={r.lo} max={r.hi} step={r.step} value={sec.box!.min[i]} onChange={(e) => setBox(i, 'min', +e.target.value)} className="w-full accent-orange-500" />
                      <span className="text-slate-400">máx.</span>
                      <input type="range" min={r.lo} max={r.hi} step={r.step} value={sec.box!.max[i]} onChange={(e) => setBox(i, 'max', +e.target.value)} className="w-full accent-orange-500" />
                    </div>
                  </div>
                );
              })}
              <button onClick={() => setSec({ ...sec, auto: false, box: fullBox() })} className="flex items-center gap-1 self-start text-slate-300 hover:text-white"><RotateCcw className="w-3 h-3" /> Restablecer al modelo completo</button>
            </div>
          )}

          <div className="border-t border-slate-700 pt-2.5 flex flex-col gap-1.5">
            <label className="flex items-center gap-2 font-semibold">
              <input type="checkbox" checked={sec.auto} onChange={(e) => setSec({ ...sec, auto: e.target.checked, mode: e.target.checked ? 'caja' : sec.mode })} />
              <Crosshair className="w-3.5 h-3.5 text-orange-400" /> Caja automática en el clash
            </label>
            <span className="text-slate-400 leading-snug">Al seleccionar un clash, la caja se ajusta al elemento más pequeño de la interferencia más el margen.</span>
            <label className="flex items-center gap-2">
              Margen
              <input type="range" min={0} max={3} step={0.05} value={sec.margin} onChange={(e) => setSec({ ...sec, margin: +e.target.value })} className="flex-1 accent-orange-500" />
              <span className="font-mono w-12 text-right">{sec.margin.toFixed(2)} m</span>
            </label>
            {sec.auto && !clashSelected && <span className="text-amber-300 flex items-center gap-1"><BoxIcon className="w-3 h-3" /> Selecciona un clash de la lista.</span>}
          </div>
        </div>
      )}
    </div>
  );
}
