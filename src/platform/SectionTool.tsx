import React from 'react';
import * as THREE from 'three';
import { Scissors, ArrowLeftRight, Trash2, Crosshair } from 'lucide-react';
import type { SectionCfg } from './three/Viewer3D';

/** Herramienta activa: plano por eje (como Navisworks: X, Y, Z) o caja de sección. */
export type SectionMode = 'off' | 'x' | 'y' | 'z' | 'caja';
export interface SectionState {
  mode: SectionMode;
  bar: boolean; // barra de herramientas visible en el visor
  align: boolean; // alinear la sección a escuadra con el modelo (si el edificio está girado)
  planes: { t: number; flip: boolean }[]; // por eje de escena 0..2 (t = 0..1 dentro del modelo)
  box: { min: [number, number, number]; max: [number, number, number] } | null; // coordenadas de escena
  auto: boolean; // caja automática en el clash seleccionado
  margin: number; // m alrededor del elemento más pequeño
}
export const SECTION_INITIAL: SectionState = {
  mode: 'off',
  bar: false,
  align: true,
  planes: [0, 1, 2].map(() => ({ t: 0.5, flip: false })),
  box: null,
  auto: false,
  margin: 0.5,
};

/** Eje de la escena (Y arriba) para cada plano con nombre de Navisworks. */
const AXIS_OF: Record<'x' | 'y' | 'z', number> = { x: 0, y: 2, z: 1 };

/** Configuración para el visor a partir del estado de la herramienta. */
export function sectionCfg(sec: SectionState, model: THREE.Box3, rot = 0): SectionCfg | null {
  if (model.isEmpty() || sec.mode === 'off') return null;
  if (sec.mode === 'caja') {
    const box = sec.box ? new THREE.Box3(new THREE.Vector3(...sec.box.min), new THREE.Vector3(...sec.box.max)) : model.clone().expandByScalar(0.05);
    return { kind: 'box', box, bounds: model, rot };
  }
  const axis = AXIS_OF[sec.mode];
  const p = sec.planes[axis];
  const lo = model.min.getComponent(axis), hi = model.max.getComponent(axis);
  return { kind: 'plane', axis, pos: lo + p.t * (hi - lo), flip: p.flip, bounds: model, rot };
}

/** Estado nuevo después de arrastrar un pin en el visor. */
export function applySectionDrag(sec: SectionState, cfg: SectionCfg): SectionState {
  if (cfg.kind === 'box') return { ...sec, auto: false, box: { min: cfg.box.min.toArray() as any, max: cfg.box.max.toArray() as any } };
  const lo = cfg.bounds.min.getComponent(cfg.axis), hi = cfg.bounds.max.getComponent(cfg.axis);
  const t = hi - lo > 1e-6 ? (cfg.pos - lo) / (hi - lo) : 0.5;
  return { ...sec, planes: sec.planes.map((p, i) => (i === cfg.axis ? { ...p, t } : p)) };
}

/** Botón de la barra superior: muestra u oculta la barra de sección del visor. */
export function SectionTool({ sec, setSec, compact }: { sec: SectionState; setSec: (s: SectionState) => void; compact?: boolean }) {
  const on = sec.mode !== 'off';
  return (
    <button
      onClick={() => setSec({ ...sec, bar: !sec.bar })}
      className={`flex items-center gap-1 rounded px-2.5 py-1 border font-semibold transition ${on || sec.bar ? 'bg-orange-500 text-white border-orange-400' : 'border-slate-500 text-white hover:bg-slate-700'}`}
      title="Herramientas de sección: plano X, Y, Z o caja, controladas con los pines dentro del modelo"
    >
      <Scissors className="w-3.5 h-3.5" /> Sección
    </button>
  );
}

// --- íconos como en Navisworks ---------------------------------------------------------------
const I = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round">{children}</svg>
);
const IconX = () => (
  <I>
    <path d="M9 4l7 3v13l-7-3z" fill="currentColor" fillOpacity={0.25} />
    <path d="M9 12H4" /><circle cx="4.5" cy="12" r="1.3" fill="currentColor" />
  </I>
);
const IconY = () => (
  <I>
    <path d="M8 7l7-3v13l-7 3z" fill="currentColor" fillOpacity={0.25} />
    <path d="M15 12l5 3" /><circle cx="19.5" cy="14.8" r="1.3" fill="currentColor" />
  </I>
);
const IconZ = () => (
  <I>
    <path d="M3 15l9-4 9 4-9 4z" fill="currentColor" fillOpacity={0.25} />
    <path d="M12 15V5" /><path d="M9.5 7.5L12 5l2.5 2.5" />
  </I>
);
const IconBox = () => (
  <I>
    <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" />
    <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
  </I>
);

const IconSquare = () => (
  <I>
    <path d="M5 19V5" /><path d="M5 19h14" /><path d="M5 14h5v5" />
  </I>
);

/** Barra inferior del visor: Plano X, Plano Y, Plano Z, Caja, Invertir, Quitar (+ caja automática en el clash). */
export function SectionBar({
  sec,
  setSec,
  modelBox,
  clashSelected,
  compact,
}: {
  sec: SectionState;
  setSec: (s: SectionState) => void;
  modelBox: () => THREE.Box3;
  clashSelected: boolean;
  /** vista dividida: barra más pequeña */
  compact?: boolean;
}) {
  if (!sec.bar) return null;
  const pick = (m: SectionMode) => {
    if (sec.mode === m) return setSec({ ...sec, mode: 'off' });
    if (m === 'caja' && !sec.box) {
      const b = modelBox().clone();
      if (b.isEmpty()) return setSec({ ...sec, mode: m });
      b.expandByScalar(Math.max(0.05, b.getSize(new THREE.Vector3()).length() * 0.005)); // sin coincidir con las caras del modelo
      return setSec({ ...sec, mode: m, box: { min: b.min.toArray() as any, max: b.max.toArray() as any } });
    }
    setSec({ ...sec, mode: m, auto: m === 'caja' ? sec.auto : false });
  };
  const isPlane = sec.mode === 'x' || sec.mode === 'y' || sec.mode === 'z';
  const flip = () => {
    if (!isPlane) return;
    const a = AXIS_OF[sec.mode as 'x' | 'y' | 'z'];
    setSec({ ...sec, planes: sec.planes.map((p, i) => (i === a ? { ...p, flip: !p.flip } : p)) });
  };
  const btn = (active: boolean, disabled = false) =>
    `flex flex-col items-center justify-center ${compact ? 'gap-0.5 w-[44px] h-[40px] rounded-md text-[9px] [&_svg]:w-4 [&_svg]:h-4' : 'gap-1 w-[76px] h-[66px] rounded-lg text-[12px]'} border font-semibold transition ${
      disabled
        ? 'border-transparent text-slate-500 cursor-default'
        : active
          ? 'border-[#e2c25a] bg-[#4a4630] text-[#f0cf5c]'
          : 'border-transparent text-white hover:bg-white/10'
    }`;
  return (
    <div className={`absolute ${compact ? 'bottom-2 gap-0.5 px-1 py-1 rounded-lg' : 'bottom-4 gap-1 px-2 py-1.5 rounded-xl'} left-1/2 -translate-x-1/2 z-20 flex items-center bg-[#12233a] border border-slate-600/70 shadow-2xl select-none max-w-[calc(100%-12px)]`}>
      <button className={btn(sec.mode === 'x')} onClick={() => pick('x')} title="Plano de sección perpendicular al eje X (Este–Oeste). Arrastra el pin para moverlo"><IconX /> Plano X</button>
      <button className={btn(sec.mode === 'y')} onClick={() => pick('y')} title="Plano de sección perpendicular al eje Y (Norte–Sur). Arrastra el pin para moverlo"><IconY /> Plano Y</button>
      <button className={btn(sec.mode === 'z')} onClick={() => pick('z')} title="Plano de sección horizontal (eje Z, altura). Arrastra el pin para moverlo"><IconZ /> Plano Z</button>
      <button className={btn(sec.mode === 'caja')} onClick={() => pick('caja')} title="Caja de sección: arrastra los 6 pines para ajustar sus caras"><IconBox /> Caja</button>
      <button className={btn(false, !isPlane)} onClick={flip} disabled={!isPlane} title="Invertir el lado del modelo que se conserva"><ArrowLeftRight className="w-6 h-6" strokeWidth={1.6} /> Invertir</button>
      <button className={btn(false)} onClick={() => setSec({ ...sec, mode: 'off', auto: false, bar: false })} title="Quitar la sección"><Trash2 className="w-6 h-6" strokeWidth={1.6} /> Quitar</button>
      <span className={`${compact ? "mx-0.5 h-8" : "mx-1 h-12"} w-px bg-slate-600`} />
      <button
        className={btn(sec.align)}
        onClick={() => setSec({ ...sec, align: !sec.align, box: null, auto: false, mode: sec.mode === 'caja' ? 'off' : sec.mode })}
        title="Alinear la sección a escuadra con el modelo (cuando el edificio está girado respecto al norte)"
      >
        <IconSquare /> Alinear
      </button>
      <span className={`${compact ? "mx-0.5 h-8" : "mx-1 h-12"} w-px bg-slate-600`} />
      <div className="flex flex-col items-center gap-1 px-1">
        <button
          className={btn(sec.auto)}
          onClick={() => setSec({ ...sec, auto: !sec.auto, mode: !sec.auto ? 'caja' : sec.mode })}
          title="Caja automática en el clash: se ajusta al elemento más pequeño de la interferencia más el margen"
        >
          <Crosshair className="w-6 h-6" strokeWidth={1.6} /> En clash
        </button>
      </div>
      {sec.auto && (
        <div className={`flex flex-col items-start gap-1 ${compact ? 'text-[9px]' : 'text-[11px]'} text-slate-200 pr-1`}>
          {!compact && <span className="font-semibold">Margen</span>}
          <select value={sec.margin} onChange={(e) => setSec({ ...sec, margin: +e.target.value })} title="Margen alrededor del elemento más pequeño" className="bg-slate-800 border border-slate-600 rounded px-1 py-0.5">
            {[0, 0.1, 0.25, 0.5, 1, 1.5, 2, 3].map((m) => <option key={m} value={m}>{m.toFixed(2)} m</option>)}
          </select>
          {!clashSelected && !compact && <span className="text-amber-300 max-w-[120px] leading-tight">Selecciona un clash</span>}
        </div>
      )}
    </div>
  );
}
