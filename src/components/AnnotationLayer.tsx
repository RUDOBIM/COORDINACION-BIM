import React, { useRef, useState } from 'react';
import { MousePointer2, StickyNote, Square, Cloud, Circle, Pencil, Minus, MoveUpRight, Trash2, X } from 'lucide-react';

/** Herramientas de anotación (markup) sobre la vista 3D de la interferencia. Coordenadas normalizadas 0–1. */
export type AnnTool = 'select' | 'note' | 'rect' | 'cloud' | 'ellipse' | 'pen' | 'line' | 'arrow';
export type AnnStatus = 'corregir' | 'aclarar' | 'aprobado' | 'comentario';
export interface Annotation {
  id: string;
  n: number;
  kind: Exclude<AnnTool, 'select'>;
  status: AnnStatus;
  width: number;
  pts: [number, number][];
  author: string;
  comment: string;
  created_at: string;
}

export const ANN_STATUS: Record<AnnStatus, { label: string; color: string }> = {
  corregir: { label: 'Corregir', color: '#e5484d' },
  aclarar: { label: 'Aclarar', color: '#f5a524' },
  aprobado: { label: 'Aprobado', color: '#2f9e44' },
  comentario: { label: 'Comentario', color: '#3b82f6' },
};

export const ANN_TOOLS: { id: AnnTool; label: string; icon: React.ElementType }[] = [
  { id: 'select', label: 'Seleccionar', icon: MousePointer2 },
  { id: 'note', label: 'Nota', icon: StickyNote },
  { id: 'rect', label: 'Área', icon: Square },
  { id: 'cloud', label: 'Nube', icon: Cloud },
  { id: 'ellipse', label: 'Elipse', icon: Circle },
  { id: 'pen', label: 'Lápiz', icon: Pencil },
  { id: 'line', label: 'Línea', icon: Minus },
  { id: 'arrow', label: 'Flecha', icon: MoveUpRight },
];

// ------------------------------------------------------------ geometría compartida (SVG y canvas)
function cloudPath(x0: number, y0: number, x1: number, y1: number, W: number, H: number): string {
  const [ax, bx] = [Math.min(x0, x1) * W, Math.max(x0, x1) * W];
  const [ay, by] = [Math.min(y0, y1) * H, Math.max(y0, y1) * H];
  const r = Math.max(6, Math.min(18, Math.min(bx - ax, by - ay) / 5));
  const seg = (xa: number, ya: number, xb: number, yb: number) => {
    const len = Math.hypot(xb - xa, yb - ya);
    const n = Math.max(1, Math.round(len / (r * 1.6)));
    let d = '';
    for (let i = 1; i <= n; i++) {
      const x = xa + ((xb - xa) * i) / n;
      const y = ya + ((yb - ya) * i) / n;
      d += ` A ${r} ${r} 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    return d;
  };
  return `M ${ax} ${ay}` + seg(ax, ay, bx, ay) + seg(bx, ay, bx, by) + seg(bx, by, ax, by) + seg(ax, by, ax, ay) + ' Z';
}

function shapePath(a: Annotation, W: number, H: number): string {
  const p = a.pts.map(([x, y]) => [x * W, y * H] as [number, number]);
  if (!p.length) return '';
  const [s, e] = [p[0], p[p.length - 1]];
  switch (a.kind) {
    case 'rect':
      return `M ${s[0]} ${s[1]} H ${e[0]} V ${e[1]} H ${s[0]} Z`;
    case 'cloud':
      return cloudPath(a.pts[0][0], a.pts[0][1], a.pts[a.pts.length - 1][0], a.pts[a.pts.length - 1][1], W, H);
    case 'ellipse': {
      const cx = (s[0] + e[0]) / 2, cy = (s[1] + e[1]) / 2, rx = Math.abs(e[0] - s[0]) / 2 || 1, ry = Math.abs(e[1] - s[1]) / 2 || 1;
      return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
    }
    case 'line':
      return `M ${s[0]} ${s[1]} L ${e[0]} ${e[1]}`;
    case 'arrow': {
      const ang = Math.atan2(e[1] - s[1], e[0] - s[0]);
      const L = 14 + a.width * 2;
      const l = [e[0] - L * Math.cos(ang - 0.45), e[1] - L * Math.sin(ang - 0.45)];
      const r = [e[0] - L * Math.cos(ang + 0.45), e[1] - L * Math.sin(ang + 0.45)];
      return `M ${s[0]} ${s[1]} L ${e[0]} ${e[1]} M ${l[0]} ${l[1]} L ${e[0]} ${e[1]} L ${r[0]} ${r[1]}`;
    }
    case 'pen':
      return p.map((q, i) => `${i ? 'L' : 'M'} ${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(' ');
    default:
      return '';
  }
}

/** punto donde va el número de la anotación */
function pinAt(a: Annotation): [number, number] {
  if (a.kind === 'note' || a.kind === 'pen' || a.kind === 'line' || a.kind === 'arrow') return a.pts[0];
  const xs = a.pts.map((p) => p[0]), ys = a.pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys)];
}

/** Dibuja las anotaciones en un canvas (para el snapshot del extraordinario). */
export function drawAnnotations(ctx: CanvasRenderingContext2D, anns: Annotation[], W: number, H: number, scale = 1) {
  for (const a of anns) {
    const col = ANN_STATUS[a.status].color;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (a.kind !== 'note') {
      ctx.strokeStyle = col;
      ctx.lineWidth = a.width * scale;
      const p = new Path2D(shapePath(a, W, H));
      if (a.kind === 'rect' || a.kind === 'ellipse' || a.kind === 'cloud') {
        ctx.fillStyle = col + '22';
        ctx.fill(p);
      }
      ctx.stroke(p);
    }
    const [px, py] = pinAt(a);
    const r = 11 * scale;
    ctx.fillStyle = col;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.arc(px * W, py * H, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${12 * scale}px Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(a.n), px * W, py * H + 0.5);
    ctx.restore();
  }
}

// ------------------------------------------------------------ barra de herramientas
export function AnnotationToolbar({
  tool,
  setTool,
  status,
  setStatus,
  width,
  setWidth,
  onClear,
  count,
}: {
  tool: AnnTool;
  setTool: (t: AnnTool) => void;
  status: AnnStatus;
  setStatus: (s: AnnStatus) => void;
  width: number;
  setWidth: (w: number) => void;
  onClear: () => void;
  count: number;
}) {
  return (
    <div className="flex items-center gap-1 bg-white/95 backdrop-blur rounded-lg border border-slate-300 shadow-lg px-1.5 py-1 text-xs text-slate-700 select-none whitespace-nowrap" onPointerDown={(e) => e.stopPropagation()}>
      {ANN_TOOLS.map((t) => (
        <button
          key={t.id}
          onClick={() => setTool(t.id)}
          title={t.label}
          className={`flex items-center gap-1 px-2 py-1 rounded-md border transition ${tool === t.id ? 'border-amber-500 bg-amber-50 text-amber-800 font-semibold' : 'border-transparent hover:bg-slate-100'}`}
        >
          <t.icon className="w-3.5 h-3.5" />
          {tool === t.id && <span>{t.label}</span>}
        </button>
      ))}
      <span className="w-px h-5 bg-slate-300 mx-1" />
      {(Object.keys(ANN_STATUS) as AnnStatus[]).map((s) => (
        <button
          key={s}
          onClick={() => setStatus(s)}
          title={ANN_STATUS[s].label}
          className={`w-5 h-5 rounded-md border-2 ${status === s ? 'border-slate-900 scale-110' : 'border-white'}`}
          style={{ background: ANN_STATUS[s].color }}
        />
      ))}
      <span className="w-px h-5 bg-slate-300 mx-1" />
      <select value={width} onChange={(e) => setWidth(Number(e.target.value))} className="text-xs border rounded px-1 py-0.5" title="Grosor">
        {[1, 2, 3, 4, 6].map((w) => <option key={w} value={w}>{w}px</option>)}
      </select>
      {count > 0 && (
        <button onClick={onClear} title="Borrar todas las anotaciones" className="ml-1 p-1 rounded hover:bg-red-50 text-red-600">
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------ capa de dibujo
export function AnnotationLayer({
  tool,
  status,
  width,
  annotations,
  highlight,
  onShape,
}: {
  tool: AnnTool;
  status: AnnStatus;
  width: number;
  annotations: Annotation[];
  highlight?: string | null;
  onShape: (a: Omit<Annotation, 'id' | 'n' | 'author' | 'comment' | 'created_at'>) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<[number, number][] | null>(null);
  const [size, setSize] = useState({ w: 1, h: 1 });
  React.useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth || 1, h: el.clientHeight || 1 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pt = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const drawing = tool !== 'select';

  const down = (e: React.PointerEvent) => {
    if (!drawing) return;
    e.preventDefault();
    const p = pt(e);
    if (tool === 'note') return onShape({ kind: 'note', status, width, pts: [p] });
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDraft([p, p]);
  };
  const move = (e: React.PointerEvent) => {
    if (!draft) return;
    const p = pt(e);
    setDraft(tool === 'pen' ? [...draft, p] : [draft[0], p]);
  };
  const up = () => {
    if (!draft) return;
    const [s, e] = [draft[0], draft[draft.length - 1]];
    const big = Math.hypot((e[0] - s[0]) * size.w, (e[1] - s[1]) * size.h) > 6 || (tool === 'pen' && draft.length > 3);
    if (big) onShape({ kind: tool as Annotation['kind'], status, width, pts: draft });
    setDraft(null);
  };

  const all: Annotation[] = draft ? [...annotations, { id: '_d', n: 0, kind: tool as Annotation['kind'], status, width, pts: draft, author: '', comment: '', created_at: '' }] : annotations;
  return (
    <div
      ref={ref}
      className={`absolute inset-0 z-[5] select-none ${drawing ? 'cursor-crosshair' : 'pointer-events-none'}`}
      style={{ touchAction: 'none' }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDraft(null)}
    >
      <svg width={size.w} height={size.h} className="absolute inset-0 overflow-visible pointer-events-none">
        {all.map((a) => {
          const col = ANN_STATUS[a.status].color;
          const hl = highlight === a.id;
          const [px, py] = a.pts.length ? pinAt(a) : [0, 0];
          return (
            <g key={a.id} opacity={a.id === '_d' ? 0.8 : 1}>
              {a.kind !== 'note' && (
                <path
                  d={shapePath(a, size.w, size.h)}
                  fill={a.kind === 'rect' || a.kind === 'ellipse' || a.kind === 'cloud' ? col + '22' : 'none'}
                  stroke={col}
                  strokeWidth={a.width + (hl ? 2 : 0)}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}
              {a.n > 0 && (
                <g>
                  <circle cx={px * size.w} cy={py * size.h} r={hl ? 14 : 11} fill={col} stroke="#fff" strokeWidth={2} />
                  <text x={px * size.w} y={py * size.h + 4} textAnchor="middle" fontSize={12} fontWeight={700} fill="#fff">{a.n}</text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ------------------------------------------------------------ formulario «Nueva anotación»
export function AnnotationForm({
  initialStatus,
  initialAuthor,
  onCancel,
  onSave,
}: {
  initialStatus: AnnStatus;
  initialAuthor: string;
  onCancel: () => void;
  onSave: (v: { author: string; status: AnnStatus; comment: string }) => void;
}) {
  const [author, setAuthor] = useState(initialAuthor);
  const [status, setStatus] = useState<AnnStatus>(initialStatus);
  const [comment, setComment] = useState('');
  return (
    <div className="absolute inset-0 z-20 bg-slate-900/30 flex items-start justify-end p-4" onPointerDown={(e) => e.stopPropagation()}>
      <div className="w-[400px] max-w-full bg-white rounded-xl shadow-2xl border text-slate-800">
        <div className="flex items-center justify-between px-5 py-3 border-b">
          <h3 className="font-bold">Nueva anotación</h3>
          <button onClick={onCancel} className="p-1 rounded hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 flex flex-col gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-slate-500">Tu nombre</span>
            <input autoFocus value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Nombre y empresa" className="border-2 border-slate-800 rounded-lg px-3 py-2 outline-none" />
          </label>
          <div className="flex flex-col gap-1">
            <span className="text-slate-500">Estatus</span>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(ANN_STATUS) as AnnStatus[]).map((s) => (
                <button key={s} onClick={() => setStatus(s)} className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border-2 ${status === s ? 'border-slate-800' : 'border-slate-200'}`}>
                  <span className="w-3 h-3 rounded-full" style={{ background: ANN_STATUS[s].color }} /> {ANN_STATUS[s].label}
                </button>
              ))}
            </div>
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-slate-500">Comentario</span>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Describe la observación…" className="border rounded-lg px-3 py-2 min-h-[80px] outline-none focus:border-slate-500" />
          </label>
        </div>
        <div className="flex justify-end gap-2 px-5 py-3 border-t">
          <button onClick={onCancel} className="px-3 py-2 rounded-lg border bg-slate-50 hover:bg-slate-100">Cancelar</button>
          <button onClick={() => onSave({ author: author.trim() || 'Usuario', status, comment: comment.trim() })} className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-semibold">Guardar nota</button>
        </div>
      </div>
    </div>
  );
}
