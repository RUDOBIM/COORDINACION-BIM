import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { ClashResult } from '../types';
import { Viewer3D } from './three/Viewer3D';
import { clashGeometry } from './roundModelStore';
import type { LoadedElement } from './three/modelLoaders';
import { Maximize, Eye } from 'lucide-react';

/**
 * Vista 3D de la interferencia con la geometría real de los modelos cargados en «Modelos (IFC/GLB/FBX)».
 * Reutiliza la geometría en memoria (no vuelve a descargar ni a procesar los archivos).
 */
export function ClashRealGeometry({ roundId, clash, snapRef }: { roundId: string; clash: ClashResult; snapRef?: React.MutableRefObject<((o?: { blob?: boolean; w?: number; h?: number }) => any) | undefined> }) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer3D | null>(null);
  const focusBox = useRef(new THREE.Box3());
  const [context, setContext] = useState(true);
  const [stats, setStats] = useState('');
  const ctxGroup = useRef<THREE.Group | null>(null);

  useEffect(() => {
    const geo = clashGeometry(roundId, clash.item1, clash.item2);
    const v = new Viewer3D(host.current!);
    viewer.current = v;
    v.scene.background = new THREE.Color('#dfe5ec');
    if (!geo) return () => v.dispose();

    const shared = (el: LoadedElement, mat: THREE.Material) => {
      const g = new THREE.Group();
      el.meshes.forEach((m) => {
        const c = new THREE.Mesh(m.geometry, mat);
        c.matrixAutoUpdate = false;
        c.matrix.copy(m.matrixWorld);
        c.matrixWorldNeedsUpdate = true;
        g.add(c);
      });
      return g;
    };

    const box = new THREE.Box3();
    if (geo.a) box.union(geo.a.box);
    if (geo.b) box.union(geo.b.box);
    focusBox.current.copy(box);

    // elementos de contexto alrededor de la interferencia (atenuados)
    const around = box.clone().expandByScalar(Math.max(3, box.getSize(new THREE.Vector3()).length() * 0.6));
    const ghost = new THREE.MeshStandardMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
    const ctx = new THREE.Group();
    let n = 0;
    for (const m of geo.models)
      for (const e of m.elements) {
        if (n >= 800 || e === geo.a || e === geo.b || !e.box.intersectsBox(around)) continue;
        ctx.add(shared(e, ghost));
        n++;
      }
    ctxGroup.current = ctx;
    v.scene.add(ctx);
    const mk = (hex: number) => new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.25, roughness: 0.5, side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
    if (geo.a) v.scene.add(shared(geo.a, mk(0xef4444)));
    if (geo.b) v.scene.add(shared(geo.b, mk(0x22c55e)));
    v.fitBox(box, 1.7);
    setStats(`${geo.a ? geo.a.name : '—'} × ${geo.b ? geo.b.name : '—'} · ${n} elementos de contexto`);

    if (snapRef) {
      const fn: any = async (o?: { blob?: boolean; w?: number; h?: number }) => {
        if (o?.blob) return v.snapshot(o.w ?? 1600, o.h ?? 1000, 'image/png');
        const blob = await v.snapshot(1600, 1000, 'image/png');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${clash.name}_3D_real.png`;
        a.click();
      };
      // vista de cámara (para conservar la revisión con sus anotaciones)
      fn.getView = () => ({ p: v.camera.position.toArray(), t: v.controls.target.toArray() });
      fn.setView = (c: { p: number[]; t: number[] }) => {
        v.camera.position.fromArray(c.p);
        v.controls.target.fromArray(c.t);
        const d = v.camera.position.distanceTo(v.controls.target);
        v.camera.near = Math.max(0.01, d / 1000);
        v.camera.far = d * 50 + 1000;
        v.camera.updateProjectionMatrix();
        v.controls.update();
        v.render();
      };
      snapRef.current = fn;
    }
    return () => {
      ghost.dispose();
      v.dispose();
      if (snapRef) snapRef.current = undefined;
    };
  }, [roundId, clash.id]);

  useEffect(() => {
    if (ctxGroup.current) {
      ctxGroup.current.visible = context;
      viewer.current?.render();
      viewer.current?.fitBox(focusBox.current, 1.7);
    }
  }, [context]);

  return (
    <div className="relative w-full h-full min-h-[380px]">
      <div ref={host} className="absolute inset-0" />
      <div className="absolute bottom-3 left-3 flex items-center gap-2 bg-slate-900/90 px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-200">
        <button onClick={() => viewer.current?.fitBox(focusBox.current, 1.7)} className="p-1 hover:bg-slate-800 rounded flex items-center gap-1" title="Encuadrar">
          <Maximize className="w-3.5 h-3.5" /> Encuadrar
        </button>
        <label className="flex items-center gap-1 cursor-pointer">
          <input type="checkbox" checked={context} onChange={(e) => setContext(e.target.checked)} />
          <Eye className="w-3.5 h-3.5" /> Contexto
        </label>
      </div>
      {stats && <div className="absolute bottom-3 right-3 text-[10px] text-slate-600 bg-white/80 rounded px-1.5 py-0.5 max-w-[60%] truncate">{stats}</div>}
    </div>
  );
}
