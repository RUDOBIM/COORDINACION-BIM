import React from 'react';
import { applyModelTransform, type LoadedModel } from './three/modelLoaders';

const UNITS: [string, number][] = [
  ['m', 1],
  ['cm', 0.01],
  ['mm', 0.001],
  ['pies', 0.3048],
  ['pulg', 0.0254],
];

/** Unidades del archivo y orientación (Z arriba). Útil sobre todo para FBX exportado desde Navisworks. */
export function ModelTransformControl({ model, onChange, dark }: { model: LoadedModel; onChange: () => void; dark?: boolean }) {
  const t = model.transform ?? { scale: 1, zUp: false };
  const cls = dark ? 'bg-slate-700 text-white border-slate-600' : 'bg-white border-slate-300';
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px]">
      <label title="Unidades en que viene el archivo">
        Unid.{' '}
        <select
          className={`border rounded px-1 py-0.5 ${cls}`}
          value={UNITS.reduce((b, u) => (Math.abs(u[1] - t.scale) < Math.abs(b[1] - t.scale) ? u : b))[1]}
          onChange={(e) => {
            applyModelTransform(model, { ...t, scale: +e.target.value });
            onChange();
          }}
        >
          {UNITS.map(([l, v]) => <option key={l} value={v}>{l}</option>)}
        </select>
      </label>
      <label className="flex items-center gap-0.5" title="Marca si el modelo aparece acostado">
        <input
          type="checkbox"
          checked={t.zUp}
          onChange={(e) => {
            applyModelTransform(model, { ...t, zUp: e.target.checked });
            onChange();
          }}
        />
        Z arriba
      </label>
    </span>
  );
}
