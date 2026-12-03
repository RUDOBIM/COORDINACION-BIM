import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useProject } from './ProjectShell';
import { addComment, fetchAll, listComments, listTracking, loadClashDetail, updateTracking } from './api';
import { generateClashSnapshotSvg } from '../utils/imageMatcher';
import { ClashMiniViewer } from './ClashMiniViewer';
import { AssignmentDonuts, type DonutDef } from './AssignmentDonuts';
import type { ClashResult } from '../types';
import { supabase } from './supabase';
import type { DbComment, Priority, Round, Tracking, TrackingStatus } from './types';
import { memberKey, memberLabel } from './types';
import { PRIORITY_LABEL, TRACKING_COLOR, TRACKING_LABEL } from './types';
import { Button, Card, Empty, inputCls, cx } from './ui';
import { navigate } from './PlatformApp';
import { AlertCircle, Box, ClipboardList, Download, ExternalLink, Image as ImageIcon, Loader2, Maximize2, MessageSquare, Minus, PanelRightClose, PanelRightOpen, Search, Send, UserCheck, X } from 'lucide-react';

interface Row {
  clash_key: string;
  id: string;
  name: string;
  test_name: string;
  status: string;
  discipline1: string | null;
  discipline2: string | null;
  grid_location: string | null;
  distance: number | null;
  item1: string | null;
  item2: string | null;
  imagePath?: string | null;
  t?: Tracking;
}

export function AssignmentsBoard() {
  const { project, rounds, members, canEdit, canCoordinate, session, userName, toast, reloadRounds, live } = useProject();
  const [roundId, setRoundId] = useState(rounds[rounds.length - 1]?.id ?? '');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<Row | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [cf, setCf] = useState<Record<string, string | undefined>>({});
  const [f, setF] = useState({ q: '', test: '', disc: '', resp: '', status: 'pendientes', mine: false });
  const [bulk, setBulk] = useState<{ responsible_email: string; responsible_discipline: string; due_date: string; priority: string; tracking_status: string }>({
    responsible_email: '',
    responsible_discipline: '',
    due_date: '',
    priority: '',
    tracking_status: '',
  });
  const round = rounds.find((r) => r.id === roundId);
  // si la ronda elegida no existe (p. ej. las rondas llegaron después), usar la última
  useEffect(() => {
    if (rounds.length && !rounds.some((r) => r.id === roundId)) setRoundId(rounds[rounds.length - 1].id);
  }, [rounds]);

  const load = async () => {
    if (!roundId) return;
    setRows(null);
    try {
      const [data, tr] = await Promise.all([
        fetchAll<any>((a, b) =>
          supabase
            .from('clashes')
            .select('clash_key,test_name,status,discipline1,discipline2,grid_location,distance,id:data->>id,name:data->>name,item1:data->item1->>itemName,item2:data->item2->>itemName,imagePath:data->>imagePath')
            .eq('round_id', roundId)
            .order('test_name')
            .order('seq')
            .range(a, b)
        ),
        listTracking(project.id),
      ]);
      const tm = new Map(tr.map((t) => [t.clash_key, t]));
      setRows((data as any[]).map((r) => ({ ...r, t: tm.get(r.clash_key) })));
    } catch (e) {
      toast.err(e);
    }
  };
  useEffect(() => {
    load();
  }, [roundId]);
  // en vivo: refresca el seguimiento sin recargar la tabla completa
  useEffect(() => {
    if (!live || !rows) return;
    listTracking(project.id)
      .then((tr) => {
        const tm = new Map(tr.map((t) => [t.clash_key, t]));
        setRows((cur) => (cur ? cur.map((r: any) => ({ ...r, t: tm.get(r.clash_key) ?? r.t })) : cur));
      })
      .catch(() => undefined);
  }, [live]);

  const memberName = (email?: string | null) => {
    if (!email) return '';
    const m = members.find((x) => memberKey(x) === email);
    return m ? memberLabel(m) : email.split('@')[0];
  };
  const today = new Date().toISOString().slice(0, 10);
  const in7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  // filtros de la barra superior
  const base = useMemo(() => {
    if (!rows) return [];
    const q = f.q.toLowerCase();
    return rows.filter((r) => {
      const st = r.t?.tracking_status ?? 'abierta';
      if (f.status === 'pendientes' && !(st === 'abierta' || st === 'en_proceso')) return false;
      if (f.status === 'vencidas' && !(r.t?.due_date && r.t.due_date < today && (st === 'abierta' || st === 'en_proceso'))) return false;
      if (f.status === 'sin_resp' && (r.t?.responsible_email || r.t?.responsible_discipline)) return false;
      if (!['pendientes', 'vencidas', 'sin_resp', ''].includes(f.status) && st !== f.status) return false;
      if (f.test && r.test_name !== f.test) return false;
      if (f.disc && r.discipline1 !== f.disc && r.discipline2 !== f.disc && r.t?.responsible_discipline !== f.disc) return false;
      if (f.resp && r.t?.responsible_email !== f.resp) return false;
      if (f.mine && r.t?.responsible_email !== session.user.email?.toLowerCase()) return false;
      if (q && ![r.name, r.item1, r.item2, r.grid_location, r.test_name].some((x) => x?.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [rows, f]);

  // categorías de los gráficos de dona (interoperables con la tabla)
  const dims = useMemo(() => {
    const comp = (r: Row) => {
      const st = r.t?.tracking_status ?? 'abierta';
      if (!(st === 'abierta' || st === 'en_proceso')) return 'cerrada';
      const d = r.t?.due_date;
      if (!d) return 'sin_fecha';
      if (d < today) return 'vencida';
      if (d <= in7) return 'semana';
      return 'posterior';
    };
    return {
      seg: (r: Row) => r.t?.tracking_status ?? 'abierta',
      pri: (r: Row) => r.t?.priority ?? 'media',
      resp: (r: Row) => r.t?.responsible_email || '_none',
      comp,
    } as Record<string, (r: Row) => string>;
  }, [today]);
  const passCf = (r: Row, skip?: string) => Object.entries(cf).every(([k, v]) => v === undefined || k === skip || dims[k](r) === v);
  const filtered = useMemo(() => base.filter((r) => passCf(r)), [base, cf, dims]);

  const PALETTE = ['#2563eb', '#7c3aed', '#0891b2', '#db2777', '#ea580c', '#65a30d', '#0d9488', '#9333ea'];
  const donuts = useMemo<DonutDef[]>(() => {
    const count = (id: string) => {
      const m = new Map<string, number>();
      for (const r of base) if (passCf(r, id)) m.set(dims[id](r), (m.get(dims[id](r)) ?? 0) + 1);
      return m;
    };
    const seg = count('seg'), pri = count('pri'), resp = count('resp'), comp = count('comp');
    const respKeys = [...resp.keys()].filter((k) => k !== '_none').sort((a, b) => (resp.get(b) ?? 0) - (resp.get(a) ?? 0));
    return [
      { id: 'seg', title: 'Seguimiento', slices: (Object.keys(TRACKING_LABEL) as TrackingStatus[]).map((k) => ({ key: k, label: TRACKING_LABEL[k], value: seg.get(k) ?? 0, color: TRACKING_COLOR[k] })) },
      { id: 'pri', title: 'Prioridad', slices: [
        { key: 'alta', label: 'Alta', value: pri.get('alta') ?? 0, color: '#dc2626' },
        { key: 'media', label: 'Media', value: pri.get('media') ?? 0, color: '#f59e0b' },
        { key: 'baja', label: 'Baja', value: pri.get('baja') ?? 0, color: '#22c55e' },
      ] },
      { id: 'resp', title: 'Responsable', slices: [
        ...respKeys.map((k, i) => ({ key: k, label: memberName(k), value: resp.get(k) ?? 0, color: PALETTE[i % PALETTE.length] })),
        { key: '_none', label: 'Sin responsable', value: resp.get('_none') ?? 0, color: '#cbd5e1' },
      ] },
      { id: 'comp', title: 'Compromiso', slices: [
        { key: 'vencida', label: 'Vencida', value: comp.get('vencida') ?? 0, color: '#dc2626' },
        { key: 'semana', label: 'Próximos 7 días', value: comp.get('semana') ?? 0, color: '#f59e0b' },
        { key: 'posterior', label: 'En plazo', value: comp.get('posterior') ?? 0, color: '#16a34a' },
        { key: 'sin_fecha', label: 'Sin fecha', value: comp.get('sin_fecha') ?? 0, color: '#94a3b8' },
        { key: 'cerrada', label: 'Cerrada', value: comp.get('cerrada') ?? 0, color: '#0ea5e9' },
      ] },
    ];
  }, [base, cf, dims, members]);

  // el panel derecho siempre muestra una interferencia: la elegida o la primera de la lista
  useEffect(() => {
    if (!rows) return;
    if (detail) {
      const fresh = rows.find((r) => r.clash_key === detail.clash_key && r.test_name === detail.test_name);
      if (fresh && fresh !== detail) setDetail(fresh);
      else if (!fresh) setDetail(filtered[0] ?? null);
    } else if (filtered.length) setDetail(filtered[0]);
  }, [rows, filtered]);

  const tests = useMemo(() => [...new Set(rows?.map((r) => r.test_name) ?? [])], [rows]);

  // cambio de seguimiento: actualiza al instante tabla, gráficos y panel; luego guarda en la nube
  const [commentsVer, setCommentsVer] = useState(0);
  const patchRows = async (keys: string[], patch: Partial<Tracking>) => {
    if (!keys.length || !Object.keys(patch).length || !rows) return;
    const ks = new Set(keys);
    const prev = new Map(rows.filter((r) => ks.has(r.clash_key)).map((r) => [r.clash_key, r.t?.tracking_status ?? 'abierta']));
    setRows((rs) => rs && rs.map((r) => (ks.has(r.clash_key) ? { ...r, t: { ...(r.t ?? ({ clash_key: r.clash_key } as Tracking)), ...patch } } : r)));
    try {
      await updateTracking(project.id, keys, patch);
      if (patch.tracking_status) {
        const ns = patch.tracking_status;
        const changed = keys.filter((k) => prev.get(k) !== ns);
        for (const k of changed) await addComment(project.id, k, `Estado de seguimiento: ${TRACKING_LABEL[prev.get(k) as TrackingStatus]} → ${TRACKING_LABEL[ns]}`, userName, round?.number, ns);
        if (changed.length) setCommentsVer((v) => v + 1);
        reloadRounds(); // conteos por estatus de la ronda (Clash Detective / Resumen)
      }
    } catch (e) {
      toast.err(e);
      load();
    }
  };

  const applyBulk = async () => {
    const patch: Partial<Tracking> = {};
    if (bulk.responsible_email) patch.responsible_email = bulk.responsible_email === '-' ? null : bulk.responsible_email;
    if (bulk.responsible_discipline) patch.responsible_discipline = bulk.responsible_discipline === '-' ? null : bulk.responsible_discipline;
    if (bulk.due_date) patch.due_date = bulk.due_date;
    if (bulk.priority) patch.priority = bulk.priority as Priority;
    if (bulk.tracking_status) patch.tracking_status = bulk.tracking_status as TrackingStatus;
    if (!Object.keys(patch).length) return;
    try {
      const n = sel.size;
      await patchRows([...sel], patch);
      toast.ok(`${n} interferencia(s) actualizadas.`);
      setSel(new Set());
    } catch (e) {
      toast.err(e);
    }
  };

  const exportCsv = () => {
    const head = ['Test', 'Interferencia', 'Estado Navisworks', 'Seguimiento', 'Prioridad', 'Responsable', 'Disciplina responsable', 'Fecha compromiso', 'Disc. 1', 'Disc. 2', 'Elemento 1', 'Elemento 2', 'Ubicación', 'Distancia (m)'];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = filtered.map((r) =>
      [r.test_name, r.name, r.status, TRACKING_LABEL[r.t?.tracking_status ?? 'abierta'], PRIORITY_LABEL[r.t?.priority ?? 'media'], r.t?.responsible_email, r.t?.responsible_discipline, r.t?.due_date, r.discipline1, r.discipline2, r.item1, r.item2, r.grid_location, r.distance?.toFixed(3)].map(esc).join(',')
    );
    const blob = new Blob(['﻿' + [head.map(esc).join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Asignaciones_${project.code || project.name}_R${round?.number}.csv`;
    a.click();
  };

  if (!rounds.length)
    return (
      <div className="max-w-3xl mx-auto p-6 bg-white rounded-xl border mt-6">
        <Empty icon={<ClipboardList className="w-12 h-12" />} title="Sin interferencias para asignar">Carga o genera una ronda primero.</Empty>
      </div>
    );

  return (
    <div className="max-w-none mx-auto p-4 sm:p-6 flex gap-4 items-start">
      <div className="flex-1 min-w-0 flex flex-col gap-4">
      {rows && rows.length > 0 && (
        <AssignmentDonuts defs={donuts} active={cf} onPick={(id, k) => setCf((c) => ({ ...c, [id]: k }))} />
      )}
      <Card
        title="Asignación y seguimiento por responsable"
        icon={<ClipboardList className="w-4 h-4 text-blue-600" />}
        actions={
          <>
            <select className={inputCls + ' !w-auto !py-1 text-xs'} value={roundId} onChange={(e) => setRoundId(e.target.value)}>
              {[...rounds].reverse().map((r) => <option key={r.id} value={r.id}>R{r.number} · {r.name}</option>)}
            </select>
            <Button size="sm" variant="outline" onClick={exportCsv}><Download className="w-3.5 h-3.5" /> CSV</Button>
          </>
        }
      >
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2 top-2.5 text-slate-400" />
            <input className={inputCls + ' !pl-7 !w-48'} placeholder="Buscar nombre, elemento, eje…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          </div>
          <select className={inputCls + ' !w-auto'} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="pendientes">Pendientes (abiertas + en proceso)</option>
            <option value="vencidas">Vencidas</option>
            <option value="sin_resp">Sin responsable</option>
            <option value="">Todas</option>
            {Object.entries(TRACKING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className={inputCls + ' !w-auto'} value={f.test} onChange={(e) => setF({ ...f, test: e.target.value })}>
            <option value="">Todos los tests</option>
            {tests.map((t) => <option key={t}>{t}</option>)}
          </select>
          <select className={inputCls + ' !w-auto'} value={f.disc} onChange={(e) => setF({ ...f, disc: e.target.value })}>
            <option value="">Todas las disciplinas</option>
            {project.disciplines.map((d) => <option key={d}>{d}</option>)}
          </select>
          <select className={inputCls + ' !w-auto'} value={f.resp} onChange={(e) => setF({ ...f, resp: e.target.value })}>
            <option value="">Todos los responsables</option>
            {members.map((m) => <option key={m.id} value={memberKey(m)}>{memberLabel(m)}</option>)}
          </select>
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <input type="checkbox" checked={f.mine} onChange={(e) => setF({ ...f, mine: e.target.checked })} /> Solo mis pendientes
          </label>
          {Object.values(cf).some((v) => v !== undefined) && (
            <button className="text-xs font-semibold text-blue-600 hover:underline" onClick={() => setCf({})}>Quitar filtros de gráficos</button>
          )}
          <span className="ml-auto text-xs text-slate-500">{filtered.length} de {rows?.length ?? 0}</span>
        </div>

        {canEdit && sel.size > 0 && (
          <div className="mt-3 flex flex-wrap items-end gap-2 bg-blue-50 border border-blue-200 rounded-lg p-3">
            <div className="text-sm font-bold text-blue-900 mr-2 flex items-center gap-1"><UserCheck className="w-4 h-4" /> {sel.size} seleccionadas</div>
            <select className={inputCls + ' !w-auto'} value={bulk.responsible_email} onChange={(e) => {
              const m = members.find((x) => memberKey(x) === e.target.value);
              setBulk({ ...bulk, responsible_email: e.target.value, responsible_discipline: m?.discipline ?? bulk.responsible_discipline });
            }}>
              <option value="">Responsable…</option>
              <option value="-">(quitar)</option>
              {members.map((m) => <option key={m.id} value={memberKey(m)}>{memberLabel(m)}{m.discipline ? ` · ${m.discipline}` : ''}</option>)}
            </select>
            <select className={inputCls + ' !w-auto'} value={bulk.responsible_discipline} onChange={(e) => setBulk({ ...bulk, responsible_discipline: e.target.value })}>
              <option value="">Disciplina…</option>
              <option value="-">(quitar)</option>
              {project.disciplines.map((d) => <option key={d}>{d}</option>)}
            </select>
            <input type="date" className={inputCls + ' !w-auto'} value={bulk.due_date} onChange={(e) => setBulk({ ...bulk, due_date: e.target.value })} title="Fecha compromiso" />
            <select className={inputCls + ' !w-auto'} value={bulk.priority} onChange={(e) => setBulk({ ...bulk, priority: e.target.value })}>
              <option value="">Prioridad…</option>
              {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select className={inputCls + ' !w-auto'} value={bulk.tracking_status} onChange={(e) => setBulk({ ...bulk, tracking_status: e.target.value })}>
              <option value="">Estado…</option>
              {Object.entries(TRACKING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <Button size="sm" onClick={applyBulk}>Aplicar</Button>
            <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Limpiar</Button>
          </div>
        )}

        <div className="mt-3 overflow-auto max-h-[calc(100vh-290px)] min-h-[320px] border rounded-lg">
          {rows === null ? (
            <div className="p-8 flex justify-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-slate-50 sticky top-0 z-10">
                <tr className="text-left text-slate-500">
                  <th className="p-2 w-6">
                    {canEdit && (
                      <input
                        type="checkbox"
                        checked={filtered.length > 0 && filtered.every((r) => sel.has(r.clash_key))}
                        onChange={(e) => setSel(e.target.checked ? new Set(filtered.map((r) => r.clash_key)) : new Set())}
                      />
                    )}
                  </th>
                  <th>Interferencia</th><th>Test</th><th>Disciplinas</th><th>Elementos</th><th>Seguimiento</th><th>Prioridad</th><th>Responsable</th><th>Compromiso</th><th>Rondas</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, 2000).map((r) => {
                  const st = r.t?.tracking_status ?? 'abierta';
                  const late = r.t?.due_date && r.t.due_date < today && (st === 'abierta' || st === 'en_proceso');
                  return (
                    <tr key={r.clash_key + r.test_name} className={cx('border-t hover:bg-blue-50/50 cursor-pointer', detail?.clash_key === r.clash_key && 'bg-blue-50')} onClick={() => setDetail(r)}>
                      <td className="p-2" onClick={(e) => e.stopPropagation()}>
                        {canEdit && (
                          <input
                            type="checkbox"
                            checked={sel.has(r.clash_key)}
                            onChange={(e) => {
                              const n = new Set(sel);
                              e.target.checked ? n.add(r.clash_key) : n.delete(r.clash_key);
                              setSel(n);
                            }}
                          />
                        )}
                      </td>
                      <td className="font-semibold text-slate-800 whitespace-nowrap">{r.name}</td>
                      <td className="max-w-[140px] truncate" title={r.test_name}>{r.test_name}</td>
                      <td className="min-w-[150px] leading-tight">{r.discipline1 ?? '?'} × {r.discipline2 ?? '?'}</td>
                      <td className="max-w-[220px]">
                        <div className="truncate" title={r.item1 ?? ''}>{r.item1}</div>
                        <div className="truncate text-slate-400" title={r.item2 ?? ''}>{r.item2}</div>
                      </td>
                      <td onClick={(e) => canEdit && e.stopPropagation()}>
                        {canEdit ? (
                          <select
                            className="px-1.5 py-0.5 rounded-full text-white font-semibold text-xs cursor-pointer outline-none appearance-none text-center"
                            style={{ background: TRACKING_COLOR[st] }}
                            value={st}
                            title="Cambiar seguimiento"
                            onChange={(e) => patchRows([r.clash_key], { tracking_status: e.target.value as TrackingStatus })}
                          >
                            {Object.entries(TRACKING_LABEL).map(([k, v]) => <option key={k} value={k} className="bg-white text-slate-800">{v}</option>)}
                          </select>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-full text-white font-semibold" style={{ background: TRACKING_COLOR[st] }}>{TRACKING_LABEL[st]}</span>
                        )}
                      </td>
                      <td onClick={(e) => canEdit && e.stopPropagation()}>
                        {canEdit ? (
                          <select className="bg-transparent text-xs rounded hover:bg-white border border-transparent hover:border-slate-300 cursor-pointer" value={r.t?.priority ?? 'media'} title="Cambiar prioridad"
                            onChange={(e) => patchRows([r.clash_key], { priority: e.target.value as Priority })}>
                            {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                          </select>
                        ) : PRIORITY_LABEL[r.t?.priority ?? 'media']}
                      </td>
                      <td className="whitespace-nowrap" onClick={(e) => canEdit && e.stopPropagation()}>
                        {canEdit ? (
                          <select className="bg-transparent text-xs rounded hover:bg-white border border-transparent hover:border-slate-300 cursor-pointer max-w-[130px]" value={r.t?.responsible_email ?? ''} title="Cambiar responsable"
                            onChange={(e) => {
                              const m = members.find((x) => memberKey(x) === e.target.value);
                              patchRows([r.clash_key], { responsible_email: e.target.value || null, ...(m?.discipline ? { responsible_discipline: m.discipline } : {}) });
                            }}>
                            <option value="">—</option>
                            {members.map((m) => <option key={m.id} value={memberKey(m)}>{memberLabel(m)}</option>)}
                          </select>
                        ) : (memberName(r.t?.responsible_email) || <span className="text-slate-400">—</span>)}
                        {r.t?.responsible_discipline && <span className="ml-1 text-[10px] bg-slate-100 rounded px-1">{r.t.responsible_discipline}</span>}
                      </td>
                      <td className={cx('whitespace-nowrap', late && 'text-red-600 font-bold')} onClick={(e) => canEdit && e.stopPropagation()}>
                        {late && <AlertCircle className="w-3 h-3 inline mr-0.5" />}
                        {canEdit ? (
                          <input type="date" className="bg-transparent text-xs rounded hover:bg-white border border-transparent hover:border-slate-300 cursor-pointer w-[110px]" value={r.t?.due_date ?? ''} title="Cambiar fecha compromiso"
                            onChange={(e) => patchRows([r.clash_key], { due_date: e.target.value || null })} />
                        ) : (r.t?.due_date ?? '—')}
                      </td>
                      <td className="text-slate-500 whitespace-nowrap">R{r.t?.first_round ?? '?'}→R{r.t?.last_round ?? '?'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {filtered.length > 2000 && <div className="p-2 text-xs text-slate-500">Mostrando 2000 de {filtered.length}; usa los filtros o exporta CSV.</div>}
        </div>
      </Card>
      </div>

      {round && (panelOpen ? (
        detail ? (
          <ClashDrawer
            row={detail}
            roundId={round.id}
            round={round}
            roundNumber={round.number}
            onClose={() => setPanelOpen(false)}
            onOpenDetective={() => navigate({ page: 'project', id: project.id, tab: 'detective', arg: `${round.id}~${detail.id}` })}
            onChanged={load}
            onPatch={(p) => patchRows([detail.clash_key], p)}
            commentsVer={commentsVer}
            canEdit={canEdit}
            canCoordinate={canCoordinate}
            userName={userName}
          />
        ) : (
          <div className="w-[400px] shrink-0 sticky top-4 h-[calc(100vh-150px)] bg-white rounded-xl border flex items-center justify-center text-sm text-slate-400">
            {rows === null ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Sin interferencias con estos filtros.'}
          </div>
        )
      ) : (
        <button
          onClick={() => setPanelOpen(true)}
          className="shrink-0 sticky top-4 h-[calc(100vh-150px)] w-10 bg-slate-900 text-white rounded-xl flex flex-col items-center gap-3 py-3 hover:bg-slate-800"
          title="Mostrar el panel de detalle"
        >
          <PanelRightOpen className="w-5 h-5" />
          <span className="text-xs font-semibold [writing-mode:vertical-rl] rotate-180">Detalle de la interferencia</span>
        </button>
      ))}
    </div>
  );
}

function ClashDrawer({
  row,
  roundId,
  round,
  roundNumber,
  onClose,
  onOpenDetective,
  onChanged,
  onPatch,
  commentsVer,
  canEdit,
  userName,
}: {
  row: Row;
  roundId: string;
  round: Round;
  roundNumber: number;
  onClose: () => void;
  onOpenDetective: () => void;
  onChanged: () => void;
  onPatch: (p: Partial<Tracking>) => Promise<void>;
  commentsVer: number;
  canEdit: boolean;
  canCoordinate: boolean;
  userName: string;
}) {
  const { project, members, toast, live } = useProject();
  const [comments, setComments] = useState<DbComment[] | null>(null);
  const [img, setImg] = useState<string | null>(null);
  const [detail, setDetail] = useState<ClashResult | null>(null);
  const [media, setMedia] = useState<'modelo' | 'imagen'>('modelo');
  const [floating, setFloating] = useState<'closed' | 'open' | 'min'>('closed');
  useEffect(() => {
    let alive = true;
    setImg(null);
    setDetail(null);
    (async () => {
      const d = await loadClashDetail(roundId, row.clash_key);
      if (alive) setDetail(d);
      if (row.imagePath) {
        const { data } = await supabase.storage.from('clash-images').createSignedUrl(row.imagePath, 3600);
        if (alive && data?.signedUrl) return setImg(data.signedUrl);
      }
      if (alive && d) setImg(generateClashSnapshotSvg(d));
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [row.clash_key, roundId]);
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<TrackingStatus>(row.t?.tracking_status ?? 'abierta');
  const [t, setT] = useState({
    responsible_email: row.t?.responsible_email ?? '',
    responsible_discipline: row.t?.responsible_discipline ?? '',
    due_date: row.t?.due_date ?? '',
    priority: row.t?.priority ?? 'media',
  });

  useEffect(() => {
    listComments(project.id, row.clash_key).then(setComments).catch(() => undefined);
  }, [commentsVer, live]);
  // si el seguimiento cambia desde la tabla o los gráficos, el panel se actualiza solo
  useEffect(() => {
    setStatus(row.t?.tracking_status ?? 'abierta');
    setT({
      responsible_email: row.t?.responsible_email ?? '',
      responsible_discipline: row.t?.responsible_discipline ?? '',
      due_date: row.t?.due_date ?? '',
      priority: row.t?.priority ?? 'media',
    });
  }, [row.t?.tracking_status, row.t?.priority, row.t?.responsible_email, row.t?.responsible_discipline, row.t?.due_date]);
  useEffect(() => {
    setComments(null);
    listComments(project.id, row.clash_key).then(setComments).catch(toast.err);
    setStatus(row.t?.tracking_status ?? 'abierta');
    setT({
      responsible_email: row.t?.responsible_email ?? '',
      responsible_discipline: row.t?.responsible_discipline ?? '',
      due_date: row.t?.due_date ?? '',
      priority: row.t?.priority ?? 'media',
    });
  }, [row.clash_key]);

  const save = async () => {
    await onPatch({
      responsible_email: t.responsible_email || null,
      responsible_discipline: t.responsible_discipline || null,
      due_date: t.due_date || null,
      priority: t.priority as Priority,
      tracking_status: status,
    });
    toast.ok('Seguimiento actualizado.');
  };


  return (
    <div className="w-[400px] shrink-0 sticky top-4 h-[calc(100vh-150px)] min-h-[480px] bg-white shadow-sm rounded-xl border overflow-hidden flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b bg-slate-900 text-white">
        <div className="min-w-0">
          <div className="font-bold truncate">{row.name}</div>
          <div className="text-xs text-slate-300 truncate">{row.test_name}</div>
        </div>
        <button onClick={onClose} title="Plegar panel" className="p-1 rounded hover:bg-slate-700"><PanelRightClose className="w-5 h-5" /></button>
      </div>
      <div className="flex-1 overflow-auto p-4 flex flex-col gap-4 text-sm">
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div><span className="text-slate-500">Estado Navisworks:</span> <b>{row.status}</b></div>
          <div><span className="text-slate-500">Distancia:</span> <b>{row.distance?.toFixed(3)} m</b></div>
          <div className="col-span-2"><span className="text-slate-500">Ubicación:</span> <b>{row.grid_location || '—'}</b></div>
          <div className="col-span-2"><span className="text-slate-500">{row.discipline1 ?? '?'}:</span> {row.item1}</div>
          <div className="col-span-2"><span className="text-slate-500">{row.discipline2 ?? '?'}:</span> {row.item2}</div>
        </div>
        {/* modelo (vista mínima con el clash encuadrado) o imagen del clash */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1 text-[11px]">
            <button onClick={() => setMedia('modelo')} className={cx('flex items-center gap-1 rounded px-2 py-0.5 font-semibold border', media === 'modelo' ? 'bg-slate-900 text-white border-slate-900' : 'text-slate-600 border-slate-300 hover:bg-slate-100')}><Box className="w-3 h-3" /> Modelo</button>
            <button onClick={() => setMedia('imagen')} className={cx('flex items-center gap-1 rounded px-2 py-0.5 font-semibold border', media === 'imagen' ? 'bg-slate-900 text-white border-slate-900' : 'text-slate-600 border-slate-300 hover:bg-slate-100')}><ImageIcon className="w-3 h-3" /> Imagen</button>
          </div>
          <div className="relative rounded-lg overflow-hidden border border-slate-300 bg-slate-900 h-[240px] shrink-0">
            {media === 'modelo' ? (
              floating === 'open' ? (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">El modelo está abierto en la ventana flotante.</div>
              ) : (
                <ClashMiniViewer round={round} clash={detail} className="absolute inset-0" />
              )
            ) : img ? (
              <img src={img} alt={row.name} className="w-full h-full object-cover" />
            ) : (
              <Loader2 className="w-5 h-5 animate-spin text-slate-400 absolute inset-0 m-auto" />
            )}
            <button
              onClick={() => { setMedia('modelo'); setFloating('open'); }}
              className="absolute bottom-1.5 right-1.5 bg-slate-900/85 hover:bg-slate-900 text-white text-[11px] rounded px-2 py-1 flex items-center gap-1 shadow"
              title="Ver el modelo más grande en una ventana flotante"
            >
              <Maximize2 className="w-3 h-3" /> Ver en Modelo
            </button>
          </div>
        </div>

        {/* ventana flotante del modelo */}
        {floating === 'open' && createPortal(
          <div className="fixed inset-0 z-[220] bg-slate-900/50 flex items-center justify-center p-4" onMouseDown={() => setFloating('min')}>
            <div className="bg-white rounded-xl shadow-2xl w-[min(1200px,92vw)] h-[min(780px,85vh)] flex flex-col overflow-hidden" onMouseDown={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-900 text-white">
                <Box className="w-4 h-4 text-cyan-300" />
                <b className="truncate">{row.name}</b>
                <span className="text-xs text-slate-300 truncate">· <span className="inline-block w-2 h-2 rounded-full bg-red-500 mx-1" />{row.item1} <span className="inline-block w-2 h-2 rounded-full bg-green-500 mx-1" />{row.item2}</span>
                <button onClick={() => setFloating('min')} className="ml-auto p-1 rounded hover:bg-slate-700" title="Minimizar"><Minus className="w-4 h-4" /></button>
                <button onClick={() => setFloating('closed')} className="p-1 rounded hover:bg-slate-700" title="Cerrar"><X className="w-4 h-4" /></button>
              </div>
              <ClashMiniViewer round={round} clash={detail} className="flex-1" />
            </div>
          </div>,
          document.body
        )}
        {floating === 'min' && createPortal(
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[220] bg-slate-900 text-white rounded-full shadow-xl flex items-center gap-2 pl-3 pr-1 py-1 text-xs">
            <Box className="w-3.5 h-3.5 text-cyan-300" />
            <button onClick={() => setFloating('open')} className="font-semibold hover:underline" title="Restaurar la ventana del modelo">Modelo · {row.name}</button>
            <button onClick={() => setFloating('closed')} className="p-1 rounded-full hover:bg-slate-700" title="Cerrar"><X className="w-3.5 h-3.5" /></button>
          </div>,
          document.body
        )}

        <div className="rounded-lg border p-3 flex flex-col gap-2">
          <div className="font-semibold text-slate-700 text-xs uppercase">Seguimiento</div>
          <div className="grid grid-cols-2 gap-2">
            <select disabled={!canEdit} className={inputCls} value={status} onChange={(e) => { setStatus(e.target.value as TrackingStatus); onPatch({ tracking_status: e.target.value as TrackingStatus }); }}>
              {Object.entries(TRACKING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select disabled={!canEdit} className={inputCls} value={t.priority} onChange={(e) => { setT({ ...t, priority: e.target.value as Priority }); onPatch({ priority: e.target.value as Priority }); }}>
              {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>Prioridad {v}</option>)}
            </select>
            <select disabled={!canEdit} className={inputCls + ' col-span-2'} value={t.responsible_email} onChange={(e) => {
              const m = members.find((x) => memberKey(x) === e.target.value);
              setT({ ...t, responsible_email: e.target.value, responsible_discipline: m?.discipline ?? t.responsible_discipline });
              onPatch({ responsible_email: e.target.value || null, responsible_discipline: (m?.discipline ?? t.responsible_discipline) || null });
            }}>
              <option value="">Sin responsable</option>
              {members.map((m) => <option key={m.id} value={memberKey(m)}>{memberLabel(m)}{m.discipline ? ` · ${m.discipline}` : ''}</option>)}
            </select>
            <select disabled={!canEdit} className={inputCls} value={t.responsible_discipline} onChange={(e) => { setT({ ...t, responsible_discipline: e.target.value }); onPatch({ responsible_discipline: e.target.value || null }); }}>
              <option value="">Disciplina…</option>
              {project.disciplines.map((d) => <option key={d}>{d}</option>)}
            </select>
            <input disabled={!canEdit} type="date" className={inputCls} value={t.due_date} onChange={(e) => { setT({ ...t, due_date: e.target.value }); onPatch({ due_date: e.target.value || null }); }} />
          </div>
          {canEdit && <Button size="sm" onClick={save}>Guardar seguimiento</Button>}
        </div>

        <div className="flex flex-col gap-2">
          <div className="font-semibold text-slate-700 text-xs uppercase flex items-center gap-1"><MessageSquare className="w-3.5 h-3.5" /> Historial y comentarios</div>
          {comments === null ? (
            <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
          ) : comments.length === 0 ? (
            <div className="text-xs text-slate-400">Sin comentarios.</div>
          ) : (
            comments.map((c) => (
              <div key={c.id} className={cx('rounded-lg p-2 text-xs', c.status_change ? 'bg-amber-50 border border-amber-100' : 'bg-slate-50')}>
                <div className="flex justify-between text-slate-500">
                  <b className="text-slate-700">{c.author_name}</b>
                  <span>{c.round_number ? `R${c.round_number} · ` : ''}{new Date(c.created_at).toLocaleString('es-MX')}</span>
                </div>
                <div className="mt-1 whitespace-pre-wrap">{c.body}</div>
              </div>
            ))
          )}
        </div>
      </div>
          {canEdit && (
        <form
          className="flex gap-2 p-3 border-t bg-white"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!body.trim()) return;
            try {
              await addComment(project.id, row.clash_key, body.trim(), userName, roundNumber);
              setBody('');
              setComments(await listComments(project.id, row.clash_key));
            } catch (err) {
              toast.err(err);
            }
          }}
        >
          <input className={inputCls} placeholder="Escribe un comentario…" value={body} onChange={(e) => setBody(e.target.value)} />
          <Button size="sm"><Send className="w-3.5 h-3.5" /></Button>
        </form>
      )}
    </div>
  );
}
