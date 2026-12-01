import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { ClashResult } from '../types';
import type { Round } from './types';
import { Viewer3D } from './three/Viewer3D';
import type { LoadedElement, LoadedModel } from './three/modelLoaders';
import { ensureRoundModels } from './isoSnapshot';
import { elementKeys, itemKeys } from './roundModelStore';
import { Loader2 } from 'lucide-react';

/** Visor 3D mínimo: solo el modelo atenuado, los dos elementos del clash (rojo/verde) y el encuadre en el choque. */
export function ClashMiniViewer({ round, clash, className = '' }: { round: Round; clash: ClashResult | null; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer3D | null>(null);
  const [models, setModels] = useState<LoadedModel[] | null>(null);
  const modelsRef = useRef<LoadedModel[]>([]);
  const [msg, setMsg] = useState('Cargando modelos…');
  const [note, setNote] = useState('');

  // visor + modelos de la ronda (compartidos con el Detective; no se vuelven a descargar)
  useEffect(() => {
    const v = new Viewer3D(host.current!);
    viewer.current = v;
    let alive = true;
    ensureRoundModels(round, (m) => alive && setMsg(m))
      .then((ms) => {
        if (!alive) return;
        ms.forEach((m) => v.addModel(m));
        modelsRef.current = ms;
        setModels(ms);
        if (!ms.length) setMsg('Esta ronda no tiene modelos en la nube (agrégalos en Rondas → Modelos).');
      })
      .catch((e) => alive && setMsg(`No se pudieron cargar los modelos: ${e?.message ?? e}`));
    return () => {
      alive = false;
      v.highlight([], false); // devolver materiales originales (modelos compartidos)
      modelsRef.current.forEach((m) => v.removeModel(m.id));
      v.dispose();
    };
  }, [round.id]);

  // resaltar y encuadrar el clash
  useEffect(() => {
    const v = viewer.current;
    if (!v || !models?.length || !clash) return;
    const index = new Map<string, LoadedElement>();
    models.forEach((m) => m.elements.forEach((e) => elementKeys(e).forEach((k) => !index.has(k) && index.set(k, e))));
    const find = (it?: ClashResult['item1']) => {
      for (const k of itemKeys(it)) {
        const e = index.get(k);
        if (e) return e;
      }
      return null;
    };
    const a = find(clash.item1);
    const b = find(clash.item2);
    v.highlight([a && { el: a, color: 0xef4444 }, b && { el: b, color: 0x22c55e }].filter(Boolean) as any, true);
    if (!a && !b) {
      setNote('Los elementos de esta interferencia no se encontraron en los modelos (se buscan por Element ID / GUID).');
      v.fitAll();
      return;
    }
    setNote(!a || !b ? 'Solo se encontró uno de los dos elementos en los modelos.' : '');
    const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
    const size = (bx: THREE.Box3) => {
      const s = bx.getSize(new THREE.Vector3());
      return Math.max(s.x, s.y, s.z);
    };
    const inter = a && b ? a.box.clone().intersect(b.box) : new THREE.Box3();
    let center: THREE.Vector3;
    let s: number;
    if (!inter.isEmpty()) {
      center = inter.getCenter(new THREE.Vector3());
      s = clamp(size(inter) * 2.5, 3, 12);
    } else {
      const u = new THREE.Box3();
      if (a) u.union(a.box);
      if (b) u.union(b.box);
      center = u.getCenter(new THREE.Vector3());
      s = clamp(Math.min(a ? size(a.box) : Infinity, b ? size(b.box) : Infinity) * 1.5, 3, 12);
    }
    // vista en perspectiva desde arriba en diagonal, como en el visor
    if (v.camera.position.distanceTo(v.controls.target) < 0.01) v.camera.position.set(1, 1, 1);
    v.fitBox(new THREE.Box3().setFromCenterAndSize(center, new THREE.Vector3(s, s, s)), 1.2);
  }, [models, clash?.id]);

  return (
    <div className={`${/\b(absolute|fixed)\b/.test(className) ? '' : 'relative'} bg-[#e8ecf2] ${className}`}>
      <div ref={host} className="absolute inset-0" />
      {!models?.length && (
        <div className="absolute inset-0 flex items-center justify-center text-center text-xs text-slate-500 p-4 gap-2">
          {!models && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
          <span>{msg}</span>
        </div>
      )}
      {note && models?.length ? <div className="absolute top-1.5 left-1.5 right-1.5 text-[10px] bg-amber-50/95 text-amber-800 rounded px-1.5 py-0.5">{note}</div> : null}
    </div>
  );
}
