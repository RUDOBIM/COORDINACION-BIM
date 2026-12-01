import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useProject } from './ProjectShell';
import { addComment, listComments, loadClashDetail } from './api';
import { ClashMiniViewer } from './ClashMiniViewer';
import type { ClashResult } from '../types';
import { AssignmentDonuts, type DonutDef } from './AssignmentDonuts';
import { extCode, extKey, listExtras, signedImages, updateExtra, type Extra } from './extraordinaries';
import { ANN_STATUS } from '../components/AnnotationLayer';
import type { DbComment, Priority, TrackingStatus } from './types';
import { memberKey, memberLabel, PRIORITY_LABEL, TRACKING_COLOR, TRACKING_LABEL } from './types';
import { Button, Card, Empty, inputCls, cx } from './ui';
import { navigate } from './PlatformApp';
import { saveBlobAs } from '../lib/saveFile';
import { AlertCircle, Box, Image as ImageIcon, Minus, Download, ExternalLink, Loader2, Maximize2, MessageSquare, PanelRightClose, PanelRightOpen, Search, Send, Star, X } from 'lucide-react';

/** Tablero de «Extraordinarios»: snapshots anotados desde «Intersección 3D», con seguimiento como Asignaciones. */
export function ExtraordinariosBoard() {
  const { project, rounds, members, canEdit, session, userName, toast } = useProject();
  const [rows, setRows] = useState<Extra[] | null>(null);
  const [imgs, setImgs] = useState<Map<string, string>>(new Map());
  const [detailId, setDetailId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [f, setF] = useState({ q: '', status: '', round: '', resp: '' });
  const [cf, setCf] = useState<Record<string, string | undefined>>({});
  const [commentsVer, setCommentsVer] = useState(0);
  const [big, setBig] = useState<string | null>(null);

  const load = async () => {
    try {
      const r = await listExtras(project.id);
      setRows(r);
      setImgs(await signedImages(r.map((x) => x.image_path!).filter(Boolean)));
    } catch (e) {
      toast.err(e);
    }
  };
  useEffect(() => {
    load();
  }, [project.id]);

  const memberName = (email?: string | null) => {
    if (!email) return '';
    const m = members.find((x) => memberKey(x) === email);
    return m ? memberLabel(m) : email.split('@')[0];
  };
  const today = new Date().toISOString().slice(0, 10);
  const in7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const pending = (r: Extra) => r.tracking_status === 'abierta' || r.tracking_status === 'en_proceso';

  const base = useMemo(() => {
    const q = f.q.toLowerCase();
    return (rows ?? []).filter((r) => {
      if (f.status === 'pendientes' && !pending(r)) return false;
      if (f.status && f.status !== 'pendientes' && r.tracking_status !== f.status) return false;
      if (f.round && r.round_id !== f.round) return false;
      if (f.resp && r.responsible_email !== f.resp) return false;
      if (q && ![extCode(r.number), r.clash_name, r.test_name, r.clash_data.item1?.elementId, r.clash_data.item2?.elementId, r.clash_data.item1?.itemName, r.clash_data.item2?.itemName, ...r.annotations.map((a) => a.comment)].some((x) => x?.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [rows, f]);

  const dims: Record<string, (r: Extra) => string> = {
    seg: (r) => r.tracking_status,
    pri: (r) => r.priority,
    resp: (r) => r.responsible_email || '_none',
    comp: (r) => (!pending(r) ? 'cerrada' : !r.due_date ? 'sin_fecha' : r.due_date < today ? 'vencida' : r.due_date <= in7 ? 'semana' : 'posterior'),
  };
  const passCf = (r: Extra, skip?: string) => Object.entries(cf).every(([k, v]) => v === undefined || k === skip || dims[k](r) === v);
  const filtered = useMemo(() => base.filter((r) => passCf(r)), [base, cf]);
  const detail = (rows ?? []).find((r) => r.id === detailId) ?? filtered[0] ?? null;

  const PALETTE = ['#2563eb', '#7c3aed', '#0891b2', '#db2777', '#ea580c', '#65a30d', '#0d9488', '#9333ea'];
  const donuts = useMemo<DonutDef[]>(() => {
    const count = (id: string) => {
      const m = new Map<string, number>();
      for (const r of base) if (passCf(r, id)) m.set(dims[id](r), (m.get(dims[id](r)) ?? 0) + 1);
      return m;
    };
    const seg = count('seg'), pri = count('pri'), resp = count('resp'), comp = count('comp');
    const rk = [...resp.keys()].filter((k) => k !== '_none').sort((a, b) => (resp.get(b) ?? 0) - (resp.get(a) ?? 0));
    return [
      { id: 'seg', title: 'Seguimiento', slices: (Object.keys(TRACKING_LABEL) as TrackingStatus[]).map((k) => ({ key: k, label: TRACKING_LABEL[k], value: seg.get(k) ?? 0, color: TRACKING_COLOR[k] })) },
      { id: 'pri', title: 'Prioridad', slices: [
        { key: 'alta', label: 'Alta', value: pri.get('alta') ?? 0, color: '#dc2626' },
        { key: 'media', label: 'Media', value: pri.get('media') ?? 0, color: '#f59e0b' },
        { key: 'baja', label: 'Baja', value: pri.get('baja') ?? 0, color: '#22c55e' },
      ] },
      { id: 'resp', title: 'Responsable', slices: [...rk.map((k, i) => ({ key: k, label: memberName(k), value: resp.get(k) ?? 0, color: PALETTE[i % PALETTE.length] })), { key: '_none', label: 'Sin responsable', value: resp.get('_none') ?? 0, color: '#cbd5e1' }] },
      { id: 'comp', title: 'Compromiso', slices: [
        { key: 'vencida', label: 'Vencida', value: comp.get('vencida') ?? 0, color: '#dc2626' },
        { key: 'semana', label: 'Próximos 7 días', value: comp.get('semana') ?? 0, color: '#f59e0b' },
        { key: 'posterior', label: 'En plazo', value: comp.get('posterior') ?? 0, color: '#16a34a' },
        { key: 'sin_fecha', label: 'Sin fecha', value: comp.get('sin_fecha') ?? 0, color: '#94a3b8' },
        { key: 'cerrada', label: 'Cerrada', value: comp.get('cerrada') ?? 0, color: '#0ea5e9' },
      ] },
    ];
  }, [base, cf, members]);

  /** cambio de seguimiento: se ve al instante y se guarda en la nube */
  const patch = async (r: Extra, p: Partial<Extra>) => {
    const prev = r.tracking_status;
    setRows((rs) => rs && rs.map((x) => (x.id === r.id ? { ...x, ...p } : x)));
    try {
      await updateExtra(r.id, p);
      if (p.tracking_status && p.tracking_status !== prev) {
        await addComment(project.id, extKey(r.id), `Estado de seguimiento: ${TRACKING_LABEL[prev]} → ${TRACKING_LABEL[p.tracking_status]}`, userName, r.round_number ?? undefined, p.tracking_status);
        setCommentsVer((v) => v + 1);
      }
    } catch (e) {
      toast.err(e);
      load();
    }
  };

  const exportCsv = () => {
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['ID', 'Ronda', 'Interferencia', 'Test', 'Element ID 1', 'Elemento 1', 'Element ID 2', 'Elemento 2', 'Seguimiento', 'Prioridad', 'Responsable', 'Compromiso', 'Anotaciones', 'Creado por', 'Fecha'];
    const lines = filtered.map((r) => [extCode(r.number), r.round_number ? `R${r.round_number}` : '', r.clash_name, r.test_name, r.clash_data.item1?.elementId, r.clash_data.item1?.itemName, r.clash_data.item2?.elementId, r.clash_data.item2?.itemName, TRACKING_LABEL[r.tracking_status], PRIORITY_LABEL[r.priority], memberName(r.responsible_email), r.due_date, r.annotations.map((a) => `${a.n}. ${ANN_STATUS[a.status].label}: ${a.comment}`).join(' | '), r.created_by_name, new Date(r.created_at).toLocaleString('es-MX')].map(esc).join(','));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + [head.map(esc).join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `Extraordinarios_${(project.code || project.name).replace(/[^\w.-]+/g, '_')}.csv`;
    a.click();
  };

  const selCls = 'bg-transparent text-xs rounded hover:bg-white border border-transparent hover:border-slate-300 cursor-pointer';

  return (
    <div className="max-w-none mx-auto p-4 sm:p-6 flex gap-4 items-start">
      <div className="flex-1 min-w-0 flex flex-col gap-4">
        {rows && rows.length > 0 && <AssignmentDonuts defs={donuts} active={cf} onPick={(id, k) => setCf((c) => ({ ...c, [id]: k }))} />}
        <Card
          title="Extraordinarios"
          icon={<Star className="w-4 h-4 text-amber-500" />}
          actions={<Button size="sm" variant="outline" onClick={exportCsv} disabled={!filtered.length}><Download className="w-3.5 h-3.5" /> CSV</Button>}
        >
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2 top-2.5 text-slate-400" />
              <input className={inputCls + ' !pl-7 !w-56'} placeholder="Buscar ID, clash, Element ID, nota…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
            </div>
            <select className={inputCls + ' !w-auto'} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              <option value="">Todos los estados</option>
              <option value="pendientes">Pendientes (abiertas + en proceso)</option>
              {Object.entries(TRACKING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select className={inputCls + ' !w-auto'} value={f.round} onChange={(e) => setF({ ...f, round: e.target.value })}>
              <option value="">Todas las rondas</option>
              {[...rounds].reverse().map((r) => <option key={r.id} value={r.id}>R{r.number} · {r.name}</option>)}
            </select>
            <select className={inputCls + ' !w-auto'} value={f.resp} onChange={(e) => setF({ ...f, resp: e.target.value })}>
              <option value="">Todos los responsables</option>
              {members.map((m) => <option key={m.id} value={memberKey(m)}>{memberLabel(m)}</option>)}
            </select>
            {Object.values(cf).some((v) => v !== undefined) && (
              <button className="text-xs font-semibold text-blue-600 hover:underline" onClick={() => setCf({})}>Quitar filtros de gráficos</button>
            )}
            <span className="ml-auto text-xs text-slate-500">{filtered.length} de {rows?.length ?? 0}</span>
          </div>

          <div className="mt-3 overflow-auto max-h-[calc(100vh-290px)] min-h-[360px] border rounded-lg">
            {rows === null ? (
              <div className="p-8 flex justify-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
            ) : !rows.length ? (
              <Empty icon={<Star className="w-10 h-10" />} title="Aún no hay extraordinarios">
                En Clash Detective abre «Intersección 3D», agrega anotaciones y pulsa «Guardar como extraordinario».
              </Empty>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 sticky top-0 z-10">
                  <tr className="text-left text-slate-500">
                    <th className="p-2">ID</th><th>Snapshot</th><th>Interferencia</th><th>Element ID 1</th><th>Element ID 2</th><th>Anotaciones</th><th>Seguimiento</th><th>Prioridad</th><th>Responsable</th><th>Compromiso</th><th>Creado</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => {
                    const late = !!(r.due_date && r.due_date < today && pending(r));
                    return (
                      <tr key={r.id} className={cx('border-t hover:bg-blue-50/50 cursor-pointer', detail?.id === r.id && 'bg-blue-50')} onClick={() => setDetailId(r.id)}>
                        <td className="p-2 font-mono font-bold text-slate-800 whitespace-nowrap">{extCode(r.number)}</td>
                        <td className="py-1.5">
                          <div className="w-[84px] h-[56px] rounded border bg-slate-200 overflow-hidden">
                            {r.image_path && imgs.get(r.image_path) && <img src={imgs.get(r.image_path)} alt="" className="w-full h-full object-cover" />}
                          </div>
                        </td>
                        <td className="px-2 min-w-[140px]">
                          <div className="font-semibold text-slate-800">{r.clash_name}</div>
                          <div className="text-[10px] text-slate-400 truncate max-w-[180px]" title={r.test_name ?? ''}>R{r.round_number} · {r.test_name}</div>
                        </td>
                        {[r.clash_data.item1, r.clash_data.item2].map((it, i) => (
                          <td key={i} className="px-1 max-w-[140px]">
                            <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-800"><span className="w-2 h-2 rounded-full" style={{ background: i ? '#22c55e' : '#ef4444' }} />{it?.elementId || '—'}</span>
                            <div className="text-[10px] text-slate-400 truncate" title={it?.itemName}>{it?.itemName}</div>
                          </td>
                        ))}
                        <td className="px-1">
                          <span className="flex -space-x-1">
                            {r.annotations.slice(0, 6).map((a) => (
                              <span key={a.id} title={`${a.n}. ${ANN_STATUS[a.status].label}: ${a.comment}`} className="w-5 h-5 rounded-full border-2 border-white text-[9px] text-white font-bold flex items-center justify-center" style={{ background: ANN_STATUS[a.status].color }}>{a.n}</span>
                            ))}
                          </span>
                        </td>
                        <td onClick={(e) => canEdit && e.stopPropagation()}>
                          {canEdit ? (
                            <select className="px-1.5 py-0.5 rounded-full text-white font-semibold text-xs cursor-pointer outline-none appearance-none text-center" style={{ background: TRACKING_COLOR[r.tracking_status] }} value={r.tracking_status} onChange={(e) => patch(r, { tracking_status: e.target.value as TrackingStatus })}>
                              {Object.entries(TRACKING_LABEL).map(([k, v]) => <option key={k} value={k} className="bg-white text-slate-800">{v}</option>)}
                            </select>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded-full text-white font-semibold" style={{ background: TRACKING_COLOR[r.tracking_status] }}>{TRACKING_LABEL[r.tracking_status]}</span>
                          )}
                        </td>
                        <td onClick={(e) => canEdit && e.stopPropagation()}>
                          {canEdit ? (
                            <select className={selCls} value={r.priority} onChange={(e) => patch(r, { priority: e.target.value as Priority })}>
                              {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                          ) : PRIORITY_LABEL[r.priority]}
                        </td>
                        <td onClick={(e) => canEdit && e.stopPropagation()}>
                          {canEdit ? (
                            <select className={selCls + ' max-w-[130px]'} value={r.responsible_email ?? ''} onChange={(e) => {
                              const m = members.find((x) => memberKey(x) === e.target.value);
                              patch(r, { responsible_email: e.target.value || null, ...(m?.discipline ? { responsible_discipline: m.discipline } : {}) });
                            }}>
                              <option value="">—</option>
                              {members.map((m) => <option key={m.id} value={memberKey(m)}>{memberLabel(m)}</option>)}
                            </select>
                          ) : memberName(r.responsible_email) || '—'}
                        </td>
                        <td className={cx('whitespace-nowrap', late && 'text-red-600 font-bold')} onClick={(e) => canEdit && e.stopPropagation()}>
                          {late && <AlertCircle className="w-3 h-3 inline mr-0.5" />}
                          {canEdit ? (
                            <input type="date" className={selCls + ' w-[110px]'} value={r.due_date ?? ''} onChange={(e) => patch(r, { due_date: e.target.value || null })} />
                          ) : r.due_date ?? '—'}
                        </td>
                        <td className="text-[10px] text-slate-500 whitespace-nowrap pr-2">{r.created_by_name}<br />{new Date(r.created_at).toLocaleDateString('es-MX')}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      </div>

      {panelOpen ? (
        detail ? (
          <ExtraDrawer
            r={detail}
            img={detail.image_path ? imgs.get(detail.image_path) ?? null : null}
            memberName={memberName}
            commentsVer={commentsVer}
            onPatch={(p) => patch(detail, p)}
            onClose={() => setPanelOpen(false)}
            onBig={setBig}
            onComment={async (body) => {
              await addComment(project.id, extKey(detail.id), body, userName, detail.round_number ?? undefined);
              setCommentsVer((v) => v + 1);
            }}
            onOpenDetective={() => detail.round_id && navigate({ page: 'project', id: project.id, tab: 'detective', arg: `${detail.round_id}~${detail.clash_id}` })}
          />
        ) : (
          <div className="w-[400px] shrink-0 sticky top-4 h-[calc(100vh-150px)] bg-white rounded-xl border flex items-center justify-center text-sm text-slate-400">
            {rows === null ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Sin extraordinarios con estos filtros.'}
          </div>
        )
      ) : (
        <button onClick={() => setPanelOpen(true)} className="shrink-0 sticky top-4 h-[calc(100vh-150px)] w-10 bg-slate-900 text-white rounded-xl flex flex-col items-center gap-3 py-3 hover:bg-slate-800" title="Mostrar el panel de detalle">
          <PanelRightOpen className="w-5 h-5" />
          <span className="text-xs font-semibold [writing-mode:vertical-rl] rotate-180">Detalle del extraordinario</span>
        </button>
      )}

      {big &&
        createPortal(
          <div className="fixed inset-0 z-[230] bg-slate-950/80 flex items-center justify-center p-6" onClick={() => setBig(null)}>
            <img src={big} alt="" className="max-w-full max-h-full rounded-lg shadow-2xl bg-white" />
            <button className="absolute top-4 right-4 p-2 rounded-full bg-white/90" onClick={() => setBig(null)}><X className="w-5 h-5" /></button>
          </div>,
          document.body
        )}
    </div>
  );
}

function ExtraDrawer({
  r,
  img,
  memberName,
  commentsVer,
  onPatch,
  onClose,
  onBig,
  onComment,
  onOpenDetective,
}: {
  r: Extra;
  img: string | null;
  memberName: (e?: string | null) => string;
  commentsVer: number;
  onPatch: (p: Partial<Extra>) => void;
  onClose: () => void;
  onBig: (u: string) => void;
  onComment: (body: string) => Promise<void>;
  onOpenDetective: () => void;
}) {
  const { project, rounds, members, canEdit, toast } = useProject();
  const [comments, setComments] = useState<DbComment[] | null>(null);
  const [body, setBody] = useState('');
  // modelo (vista con el clash encuadrado, como en «Asignaciones») o imagen anotada
  const round = rounds.find((x) => x.id === r.round_id) ?? null;
  const [media, setMedia] = useState<'modelo' | 'imagen'>('imagen');
  const [floating, setFloating] = useState<'closed' | 'open' | 'min'>('closed');
  const [clash, setClash] = useState<ClashResult | null>(null);
  useEffect(() => {
    let alive = true;
    setClash(null);
    if (r.round_id) loadClashDetail(r.round_id, r.clash_key).then((d) => alive && setClash(d)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [r.id]);
  const tabCls = (on: boolean) => cx('flex items-center gap-1 rounded px-2 py-0.5 font-semibold border', on ? 'bg-slate-900 text-white border-slate-900' : 'text-slate-600 border-slate-300 hover:bg-slate-100');
  useEffect(() => {
    setComments(null);
    listComments(project.id, extKey(r.id)).then(setComments).catch(() => setComments([]));
  }, [r.id, commentsVer]);
  const d = r.clash_data;
  return (
    <aside className="w-[420px] shrink-0 sticky top-4 h-[calc(100vh-150px)] bg-white rounded-xl border overflow-hidden flex flex-col text-sm">
      <div className="bg-slate-900 text-white px-4 py-3 flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <div className="font-bold flex items-center gap-2"><Star className="w-4 h-4 text-amber-400" />{extCode(r.number)} · {r.clash_name}</div>
          <div className="text-[11px] text-slate-300 truncate">R{r.round_number} · {r.test_name}</div>
        </div>
        <button onClick={onClose} className="p-1 rounded hover:bg-slate-800" title="Plegar"><PanelRightClose className="w-5 h-5" /></button>
      </div>
      <div className="flex-1 overflow-auto p-4 flex flex-col gap-3 [&>*]:shrink-0">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1 text-[11px]">
            <button onClick={() => setMedia('modelo')} className={tabCls(media === 'modelo')}><Box className="w-3 h-3" /> Modelo</button>
            <button onClick={() => setMedia('imagen')} className={tabCls(media === 'imagen')}><ImageIcon className="w-3 h-3" /> Imagen</button>
          </div>
          <div className="relative shrink-0 rounded-lg border bg-slate-100 overflow-hidden aspect-[16/10]">
            {media === 'modelo' ? (
              !round ? (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">Ronda no disponible.</div>
              ) : floating === 'open' ? (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">El modelo está abierto en la ventana flotante.</div>
              ) : (
                <ClashMiniViewer round={round} clash={clash} className="absolute inset-0" />
              )
            ) : img ? (
              <img src={img} alt="" className="w-full h-full object-contain" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
            )}
            {media === 'imagen' && img && (
              <button onClick={() => onBig(img)} className="absolute bottom-2 right-2 bg-slate-900/85 text-white text-xs rounded px-2 py-1 flex items-center gap-1"><Maximize2 className="w-3.5 h-3.5" /> Ver grande</button>
            )}
            {media === 'modelo' && round && (
              <button onClick={() => setFloating('open')} className="absolute bottom-2 right-2 bg-slate-900/85 hover:bg-slate-900 text-white text-xs rounded px-2 py-1 flex items-center gap-1 shadow" title="Ver el modelo más grande en una ventana flotante"><Maximize2 className="w-3.5 h-3.5" /> Ver en Modelo</button>
            )}
          </div>
        </div>
        {floating === 'open' && round && createPortal(
          <div className="fixed inset-0 z-[220] bg-slate-900/50 flex items-center justify-center p-4" onMouseDown={() => setFloating('min')}>
            <div className="bg-white rounded-xl shadow-2xl w-[min(1200px,92vw)] h-[min(780px,85vh)] flex flex-col overflow-hidden" onMouseDown={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-900 text-white">
                <Box className="w-4 h-4 text-cyan-300" />
                <b className="truncate">{extCode(r.number)} · {r.clash_name}</b>
                <button onClick={() => setFloating('min')} className="ml-auto p-1 rounded hover:bg-slate-700" title="Minimizar"><Minus className="w-4 h-4" /></button>
                <button onClick={() => setFloating('closed')} className="p-1 rounded hover:bg-slate-700" title="Cerrar"><X className="w-4 h-4" /></button>
              </div>
              <ClashMiniViewer round={round} clash={clash} className="flex-1" />
            </div>
          </div>,
          document.body
        )}
        {floating === 'min' && createPortal(
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[220] bg-slate-900 text-white rounded-full shadow-xl flex items-center gap-2 pl-3 pr-1 py-1 text-xs">
            <Box className="w-3.5 h-3.5 text-cyan-300" />
            <button onClick={() => setFloating('open')} className="font-semibold hover:underline">Modelo · {extCode(r.number)}</button>
            <button onClick={() => setFloating('closed')} className="p-1 rounded-full hover:bg-slate-700" title="Cerrar"><X className="w-3.5 h-3.5" /></button>
          </div>,
          document.body
        )}
        <div className="flex flex-wrap gap-2 text-xs">
          <button onClick={onOpenDetective} className="text-blue-600 hover:underline flex items-center gap-1"><ExternalLink className="w-3.5 h-3.5" /> Ver en Clash Detective</button>
          {img && (
            <button
              onClick={async () => {
                const name = `${extCode(r.number)}_${(r.clash_name || '').replace(/[^\w.-]+/g, '_')}.png`;
                const res = await saveBlobAs(name, async () => (await fetch(img)).blob());
                if (res === 'saved') toast.ok('Imagen guardada en la carpeta elegida.');
                else if (res === 'download') toast.ok('Tu navegador no permitió elegir carpeta (sitio sin https); la imagen se descargó en Descargas.');
              }}
              className="text-blue-600 hover:underline flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> Guardar imagen en…
            </button>
          )}
          {r.onedrive_path && <span className="text-slate-400 truncate" title={r.onedrive_path}>Guardado: {r.onedrive_path.includes('/') ? '…/' + r.onedrive_path.split('/').slice(-2).join('/') : r.onedrive_path}</span>}
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          <span className="text-slate-500">Estatus Navisworks: <b className="text-slate-800">{d.status}</b></span>
          <span className="text-slate-500">Distancia: <b className="text-slate-800">{d.distance?.toFixed(3)} m</b></span>
          <span className="text-slate-500 col-span-2">Ubicación: <b className="text-slate-800">{d.gridLocation || '—'}</b></span>
          {[d.item1, d.item2].map((it, i) => (
            <span key={i} className="text-slate-500 col-span-2 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ background: i ? '#22c55e' : '#ef4444' }} />
              <b className="font-mono text-slate-800">{it?.elementId || '—'}</b> {it?.itemName}
            </span>
          ))}
        </div>

        <div className="rounded-lg border p-3 flex flex-col gap-2">
          <div className="font-semibold text-slate-700 text-xs uppercase">Seguimiento</div>
          <div className="grid grid-cols-2 gap-2">
            <select disabled={!canEdit} className={inputCls} value={r.tracking_status} onChange={(e) => onPatch({ tracking_status: e.target.value as TrackingStatus })}>
              {Object.entries(TRACKING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select disabled={!canEdit} className={inputCls} value={r.priority} onChange={(e) => onPatch({ priority: e.target.value as Priority })}>
              {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>Prioridad {v}</option>)}
            </select>
            <select disabled={!canEdit} className={inputCls + ' col-span-2'} value={r.responsible_email ?? ''} onChange={(e) => {
              const m = members.find((x) => memberKey(x) === e.target.value);
              onPatch({ responsible_email: e.target.value || null, ...(m?.discipline ? { responsible_discipline: m.discipline } : {}) });
            }}>
              <option value="">Sin responsable</option>
              {members.map((m) => <option key={m.id} value={memberKey(m)}>{memberLabel(m)}{m.discipline ? ` · ${m.discipline}` : ''}</option>)}
            </select>
            <select disabled={!canEdit} className={inputCls} value={r.responsible_discipline ?? ''} onChange={(e) => onPatch({ responsible_discipline: e.target.value || null })}>
              <option value="">Disciplina…</option>
              {project.disciplines.map((x) => <option key={x}>{x}</option>)}
            </select>
            <input disabled={!canEdit} type="date" className={inputCls} value={r.due_date ?? ''} onChange={(e) => onPatch({ due_date: e.target.value || null })} title="Fecha compromiso" />
          </div>
        </div>

        <div>
          <div className="font-semibold text-slate-700 text-xs uppercase mb-1">Anotaciones ({r.annotations.length})</div>
          <div className="border rounded-lg divide-y">
            {r.annotations.map((a) => (
              <div key={a.id} className="flex items-start gap-2 px-3 py-2">
                <span className="w-6 h-6 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0" style={{ background: ANN_STATUS[a.status].color }}>{a.n}</span>
                <div className="min-w-0">
                  <div className="text-[10px] text-slate-500">{r.clash_name} · {ANN_STATUS[a.status].label}</div>
                  <div className="font-semibold text-slate-800 break-words">{a.comment || <span className="text-slate-400 italic">Sin comentario</span>}</div>
                  <div className="text-[10px] text-slate-400">{a.author} · {new Date(a.created_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="font-semibold text-slate-700 text-xs uppercase mb-1 flex items-center gap-1"><MessageSquare className="w-3.5 h-3.5" /> Historial y comentarios</div>
          {comments === null ? (
            <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
          ) : !comments.length ? (
            <p className="text-xs text-slate-400">Sin comentarios.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {comments.map((c) => (
                <div key={c.id} className="text-xs border-l-2 border-slate-200 pl-2">
                  <div className="text-slate-500"><b className="text-slate-700">{c.author_name}</b> · {new Date(c.created_at).toLocaleString('es-MX')}</div>
                  <div className="text-slate-800 whitespace-pre-wrap">{c.body}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {canEdit && (
        <div className="border-t p-3 flex gap-2">
          <input className={inputCls} placeholder="Escribe un comentario…" value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={async (e) => { if (e.key === 'Enter' && body.trim()) { await onComment(body.trim()).catch(toast.err); setBody(''); } }} />
          <Button onClick={async () => { if (!body.trim()) return; await onComment(body.trim()).catch(toast.err); setBody(''); }}><Send className="w-4 h-4" /></Button>
        </div>
      )}
    </aside>
  );
}
