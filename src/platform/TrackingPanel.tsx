import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  PieChart,
  Pie,
  Cell,
  BarChart,
} from 'recharts';
import { useProject } from './ProjectShell';
import { listTracking, loadProjectClashes, loadRoundTests } from './api';
import type { ClashLite, Tracking, TrackingStatus } from './types';
import { TRACKING_COLOR, TRACKING_LABEL } from './types';
import { Button, Card, Empty, Stat, inputCls } from './ui';
import { compareNavisworksVersions, type GlobalVersionComparison } from '../utils/versionComparator';
import { generateSearchableVersionComparePdf } from '../utils/generateVersionComparePdf';
import { navigate } from './PlatformApp';
import { VersionComparePanel } from '../components/VersionComparePanel';
import { RoundModelsViewer } from './RoundModelsViewer';
import { STATUS_COLORS } from '../App';
import type { ClashTest } from '../types';
import { Activity, FileDown, GitCompare, Grid3x3, LineChart, Loader2, PieChart as PieIcon, TrendingDown } from 'lucide-react';

export interface RoundSeries {
  label: string;
  number: number;
  total: number;
  nuevas: number;
  persistentes: number;
  resueltas: number;
}

export function buildSeries(rounds: { id: string; number: number }[], clashes: ClashLite[]): RoundSeries[] {
  const byRound = new Map<string, Set<string>>();
  clashes.forEach((c) => {
    if (!byRound.has(c.round_id)) byRound.set(c.round_id, new Set());
    byRound.get(c.round_id)!.add(c.clash_key);
  });
  let prev = new Set<string>();
  const everSeen = new Set<string>();
  return rounds.map((r) => {
    const cur = byRound.get(r.id) ?? new Set<string>();
    let nuevas = 0;
    let persistentes = 0;
    cur.forEach((k) => (prev.has(k) || everSeen.has(k) ? persistentes++ : nuevas++));
    let resueltas = 0;
    prev.forEach((k) => !cur.has(k) && resueltas++);
    cur.forEach((k) => everSeen.add(k));
    prev = cur;
    return { label: `R${r.number}`, number: r.number, total: cur.size, nuevas, persistentes, resueltas };
  });
}

export function TrackingPanel() {
  const { project, rounds, toast } = useProject();
  const [clashes, setClashes] = useState<ClashLite[] | null>(null);
  const [tracking, setTracking] = useState<Tracking[]>([]);

  useEffect(() => {
    Promise.all([loadProjectClashes(project.id), listTracking(project.id)])
      .then(([c, t]) => {
        setClashes(c);
        setTracking(t);
      })
      .catch(toast.err);
  }, [project.id, rounds.length]);

  const latest = rounds[rounds.length - 1];
  const series = useMemo(() => (clashes ? buildSeries(rounds, clashes) : []), [rounds, clashes]);
  const latestClashes = useMemo(() => (clashes && latest ? clashes.filter((c) => c.round_id === latest.id) : []), [clashes, latest]);
  const trackMap = useMemo(() => new Map(tracking.map((t) => [t.clash_key, t])), [tracking]);

  const statusCounts = useMemo(() => {
    const keys = new Set(latestClashes.map((c) => c.clash_key));
    const counts: Record<TrackingStatus, number> = { abierta: 0, en_proceso: 0, resuelta: 0, validada: 0, no_aplica: 0 };
    keys.forEach((k) => counts[trackMap.get(k)?.tracking_status ?? 'abierta']++);
    return counts;
  }, [latestClashes, trackMap]);

  const today = new Date().toISOString().slice(0, 10);
  const overdue = useMemo(() => {
    const keys = new Set(latestClashes.map((c) => c.clash_key));
    return tracking.filter(
      (t) => keys.has(t.clash_key) && t.due_date && t.due_date < today && (t.tracking_status === 'abierta' || t.tracking_status === 'en_proceso')
    ).length;
  }, [tracking, latestClashes]);
  const unassigned = useMemo(() => {
    const keys = new Set(latestClashes.map((c) => c.clash_key));
    return [...keys].filter((k) => !trackMap.get(k)?.responsible_email && !trackMap.get(k)?.responsible_discipline).length;
  }, [latestClashes, trackMap]);

  // Matriz de disciplinas (última ronda)
  const matrix = useMemo(() => {
    const disc = [...project.disciplines, 'S/D'];
    const m: Record<string, Record<string, number>> = {};
    disc.forEach((a) => (m[a] = Object.fromEntries(disc.map((b) => [b, 0]))));
    latestClashes.forEach((c) => {
      const a = c.discipline1 && m[c.discipline1] ? c.discipline1 : 'S/D';
      const b = c.discipline2 && m[c.discipline2] ? c.discipline2 : 'S/D';
      const [x, y] = disc.indexOf(a) <= disc.indexOf(b) ? [a, b] : [b, a];
      m[x][y]++;
    });
    const used = disc.filter((d) => disc.some((e) => m[d][e] || m[e][d]));
    const max = Math.max(1, ...used.flatMap((a) => used.map((b) => m[a][b])));
    return { used, m, max };
  }, [latestClashes, project.disciplines]);

  // Por test a lo largo de las rondas
  const byTest = useMemo(() => {
    const names = new Set<string>();
    rounds.forEach((r) => Object.keys(r.stats.byTest ?? {}).forEach((n) => names.add(n)));
    return {
      names: [...names],
      data: rounds.map((r) => ({ label: `R${r.number}`, ...(r.stats.byTest ?? {}) })),
    };
  }, [rounds]);

  if (rounds.length === 0)
    return (
      <div className="max-w-4xl mx-auto p-6">
        <div className="bg-white rounded-xl border">
          <Empty icon={<LineChart className="w-12 h-12" />} title="El seguimiento empieza con la primera ronda">
            Carga un reporte XML de Navisworks en «Rondas».
            <div className="mt-4 flex justify-center gap-2">
              <Button onClick={() => navigate({ page: 'project', id: project.id, tab: 'rondas' })}>Cargar ronda</Button>

            </div>
          </Empty>
        </div>
      </div>
    );

  const first = series[0];
  const last = series[series.length - 1];
  const reduction = first && last && first.total ? ((first.total - last.total) / first.total) * 100 : 0;
  const PALETTE = ['#2563eb', '#f97316', '#16a34a', '#a855f7', '#0ea5e9', '#e11d48', '#ca8a04', '#14b8a6', '#64748b'];

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 flex flex-col gap-5">
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Stat label="Rondas" value={rounds.length} sub={`Última: ${latest.issued_at}`} />
        <Stat label={`Interferencias R${latest.number}`} value={latest.stats.total} sub={last ? `${last.nuevas} nuevas · ${last.resueltas} resueltas` : ''} />
        <Stat label="Reducción vs R1" value={`${reduction.toFixed(0)}%`} color={reduction >= 0 ? '#16a34a' : '#dc2626'} sub={first ? `${first.total} → ${last.total}` : ''} />
        <Stat label="Abiertas / en proceso" value={statusCounts.abierta + statusCounts.en_proceso} color="#dc2626" />
        <Stat label="Vencidas" value={overdue} color={overdue ? '#dc2626' : '#16a34a'} sub="Fecha compromiso pasada" />
        <Stat label="Sin responsable" value={unassigned} color={unassigned ? '#d97706' : '#16a34a'} />
      </div>

      <div className="grid lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2" title="Curva de seguimiento por ronda" icon={<TrendingDown className="w-4 h-4 text-blue-600" />}>
          {clashes === null ? (
            <div className="h-72 flex items-center justify-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer>
                <ComposedChart data={series} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="persistentes" name="Persistentes" stackId="a" fill="#f97316" />
                  <Bar dataKey="nuevas" name="Nuevas" stackId="a" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  <Line dataKey="resueltas" name="Resueltas vs ronda anterior" stroke="#16a34a" strokeWidth={2.5} dot={{ r: 4 }} />
                  <Line dataKey="total" name="Total" stroke="#0f172a" strokeWidth={2} strokeDasharray="5 4" dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title={`Estado de seguimiento (R${latest.number})`} icon={<PieIcon className="w-4 h-4 text-blue-600" />}>
          <div className="h-56">
            <ResponsiveContainer>
              <PieChart>
                <Pie
                  data={(Object.keys(statusCounts) as TrackingStatus[]).filter((k) => statusCounts[k]).map((k) => ({ name: TRACKING_LABEL[k], value: statusCounts[k], k }))}
                  dataKey="value"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={2}
                >
                  {(Object.keys(statusCounts) as TrackingStatus[]).filter((k) => statusCounts[k]).map((k) => <Cell key={k} fill={TRACKING_COLOR[k]} />)}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-2 gap-1 text-xs">
            {(Object.keys(statusCounts) as TrackingStatus[]).map((k) => (
              <div key={k} className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: TRACKING_COLOR[k] }} />
                {TRACKING_LABEL[k]} <b className="ml-auto tabular-nums">{statusCounts[k]}</b>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <Card title="Interferencias por test y ronda" icon={<Activity className="w-4 h-4 text-blue-600" />}>
          <div className="h-72">
            <ResponsiveContainer>
              <BarChart data={byTest.data} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {byTest.names.map((n, i) => <Bar key={n} dataKey={n} stackId="t" fill={PALETTE[i % PALETTE.length]} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title={`Matriz de disciplinas (R${latest.number})`} icon={<Grid3x3 className="w-4 h-4 text-blue-600" />}>
          {matrix.used.length === 0 ? (
            <div className="text-sm text-slate-500">Sin datos de disciplina.</div>
          ) : (
            <div className="overflow-auto">
              <table className="text-xs border-collapse mx-auto">
                <thead>
                  <tr>
                    <th />
                    {matrix.used.map((d) => <th key={d} className="px-2 py-1 font-semibold text-slate-600">{d}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {matrix.used.map((a, i) => (
                    <tr key={a}>
                      <th className="px-2 py-1 text-right font-semibold text-slate-600">{a}</th>
                      {matrix.used.map((b, j) => {
                        const v = j >= i ? matrix.m[a][b] : null;
                        return (
                          <td
                            key={b}
                            className="w-11 h-9 text-center tabular-nums border border-white rounded"
                            style={{
                              background: v ? `rgba(239,68,68,${0.12 + 0.75 * (v / matrix.max)})` : v === 0 ? '#f8fafc' : 'transparent',
                              color: v && v / matrix.max > 0.5 ? '#fff' : '#334155',
                              fontWeight: v ? 700 : 400,
                            }}
                          >
                            {v === null ? '' : v || '·'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[11px] text-slate-400 mt-2 text-center">
                Disciplina deducida de la ruta/capa/archivo de cada elemento. «S/D» = sin disciplina reconocida.
              </p>
            </div>
          )}
        </Card>
      </div>

    </div>
  );
}

const DIFF_LABEL: Record<string, { t: string; c: string }> = {
  new_in_v2: { t: 'Nueva', c: 'bg-red-100 text-red-700' },
  resolved_in_v2: { t: 'Resuelta', c: 'bg-emerald-100 text-emerald-700' },
  status_changed: { t: 'Cambió estado', c: 'bg-sky-100 text-sky-700' },
  persistent: { t: 'Persistente', c: 'bg-orange-100 text-orange-700' },
  removed_in_v2: { t: 'Eliminada', c: 'bg-slate-100 text-slate-600' },
};

export function ComparePanel() {
  const { rounds, project, toast } = useProject();
  const [a, setA] = useState(rounds.length > 1 ? rounds[rounds.length - 2].id : rounds[0]?.id ?? '');
  const [b, setB] = useState(rounds[rounds.length - 1]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState<ClashTest[]>([]);
  const [p1, setP1] = useState<any>(null);
  const [p2, setP2] = useState<any>(null);
  // qué ronda corresponde a cada conjunto de tests cargado (por identidad del arreglo)
  const sourceRef = React.useRef(new Map<ClashTest[], (typeof rounds)[number]>());

  const meta = (r: (typeof rounds)[number]) => ({
    id: r.id,
    name: `R${r.number} · ${r.name}`,
    versionTag: `R${r.number}`,
    date: r.issued_at,
    author: project.name,
    fileName: r.name,
  });

  const loadRounds = async () => {
    const ra = rounds.find((r) => r.id === a);
    const rb = rounds.find((r) => r.id === b);
    if (!ra || !rb) return;
    setBusy(true);
    try {
      const [ta, tb] = await Promise.all([loadRoundTests(ra), loadRoundTests(rb)]);
      sourceRef.current.set(ta, ra);
      sourceRef.current.set(tb, rb);
      setP1({ token: Date.now(), tests: ta, meta: meta(ra) });
      setP2({ token: Date.now() + 1, tests: tb, meta: meta(rb) });
      setCurrent(tb);
      toast.ok(`Comparador cargado: R${ra.number} (Versión 1) vs R${rb.number} (Versión 2).`);
    } catch (e) {
      toast.err(e);
    } finally {
      setBusy(false);
    }
  };

  // al abrir: la última ronda queda disponible como «Usar actual»
  useEffect(() => {
    const last = rounds[rounds.length - 1];
    if (last)
      loadRoundTests(last)
        .then((t) => {
          sourceRef.current.set(t, last);
          setCurrent(t);
        })
        .catch(() => undefined);
  }, [rounds.length]);

  return (
    <div className="max-w-[1500px] mx-auto p-4 sm:p-6 flex flex-col gap-4">
      {rounds.length > 0 && (
        <Card title="Cargar rondas del proyecto en el comparador" icon={<GitCompare className="w-4 h-4 text-blue-600" />}>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-semibold text-slate-600">Versión 1 (anterior)
              <select className={inputCls + ' mt-1'} value={a} onChange={(e) => setA(e.target.value)}>
                {rounds.map((r) => <option key={r.id} value={r.id}>R{r.number} · {r.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">Versión 2 (nueva)
              <select className={inputCls + ' mt-1'} value={b} onChange={(e) => setB(e.target.value)}>
                {rounds.map((r) => <option key={r.id} value={r.id}>R{r.number} · {r.name}</option>)}
              </select>
            </label>
            <Button onClick={loadRounds} loading={busy} disabled={!a || !b}>Cargar en el comparador</Button>
            <span className="text-xs text-slate-500">También puedes cargar XML o carpetas directamente en cada versión, como antes.</span>
          </div>
        </Card>
      )}

      {/* Comparador de versiones original completo */}
      <VersionComparePanel
        currentTests={current}
        statusColors={STATUS_COLORS}
        presetV1={p1}
        presetV2={p2}
        renderModelViewer={({ side, tests, clash, onSelectClash }) => {
          const r = sourceRef.current.get(tests);
          if (!r) return null;
          if (!(r.models ?? []).length)
            return (
              <div className="h-full flex items-center justify-center text-center text-xs text-slate-400 p-6">
                R{r.number} no tiene modelos (IFC/GLB/FBX) vinculados.<br />Agrégalos en Rondas → botón «Carpeta».
              </div>
            );
          const all = tests.flatMap((t) => t.results);
          const units = tests.find((t) => t.name === clash?.testName)?.units ?? tests[0]?.units;
          return (
            <RoundModelsViewer
              key={side + r.id}
              projectId={project.id}
              roundId={r.id}
              roundModels={r.models ?? []}
              clashes={all}
              selectedClash={clash}
              onSelectClash={onSelectClash}
              units={units}
              compact
            />
          );
        }}
      />

      {rounds.length > 1 && (
        <details className="bg-white rounded-xl border border-slate-200 shadow-sm">
          <summary className="px-4 py-3 text-sm font-bold text-slate-700 cursor-pointer">Resumen rápido entre rondas (con PDF)</summary>
          <div className="p-2">
            <CompareRounds />
          </div>
        </details>
      )}
    </div>
  );
}

function CompareRounds() {
  const { rounds, project, toast } = useProject();
  const [a, setA] = useState(rounds.length > 1 ? rounds[rounds.length - 2].id : '');
  const [b, setB] = useState(rounds.length ? rounds[rounds.length - 1].id : '');
  const [busy, setBusy] = useState(false);
  const [cmp, setCmp] = useState<GlobalVersionComparison | null>(null);
  const [filter, setFilter] = useState('all');

  const run = async () => {
    const ra = rounds.find((r) => r.id === a)!;
    const rb = rounds.find((r) => r.id === b)!;
    setBusy(true);
    try {
      const [ta, tb] = await Promise.all([loadRoundTests(ra), loadRoundTests(rb)]);
      const meta = (r: typeof ra) => ({ id: r.id, name: r.name, versionTag: `R${r.number}`, date: r.issued_at, author: project.name });
      setCmp(compareNavisworksVersions(ta, tb, meta(ra), meta(rb)));
    } catch (e) {
      toast.err(e);
    } finally {
      setBusy(false);
    }
  };

  const rows = cmp ? cmp.allClashesDiff.filter((d) => filter === 'all' || d.diffType === filter) : [];

  return (
    <Card
      title="Comparar rondas"
      icon={<GitCompare className="w-4 h-4 text-blue-600" />}
      actions={
        cmp && (
          <Button size="sm" variant="outline" onClick={() => generateSearchableVersionComparePdf(cmp).save(`Comparacion_${cmp.version1Meta.versionTag}_vs_${cmp.version2Meta.versionTag}.pdf`)}>
            <FileDown className="w-3.5 h-3.5" /> PDF
          </Button>
        )
      }
    >
      {rounds.length < 2 ? (
        <div className="text-sm text-slate-500">Se necesitan al menos dos rondas para comparar.</div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-semibold text-slate-600">Base
              <select className={inputCls + ' mt-1'} value={a} onChange={(e) => setA(e.target.value)}>
                {rounds.map((r) => <option key={r.id} value={r.id}>R{r.number} · {r.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">Contra
              <select className={inputCls + ' mt-1'} value={b} onChange={(e) => setB(e.target.value)}>
                {rounds.map((r) => <option key={r.id} value={r.id}>R{r.number} · {r.name}</option>)}
              </select>
            </label>
            <Button onClick={run} loading={busy} disabled={a === b}>Comparar</Button>
          </div>
          {cmp && (
            <div className="mt-4">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                <Stat label={cmp.version1Meta.versionTag} value={cmp.v1GlobalStats.total} />
                <Stat label={cmp.version2Meta.versionTag} value={cmp.v2GlobalStats.total} sub={`${cmp.deltaTotal >= 0 ? '+' : ''}${cmp.deltaTotal} (${cmp.deltaTotalPct.toFixed(1)}%)`} />
                <Stat label="Nuevas" value={cmp.totalNewInV2} color="#dc2626" />
                <Stat label="Resueltas" value={cmp.totalResolvedInV2} color="#16a34a" />
                <Stat label="Persistentes" value={cmp.totalPersistent + cmp.totalStatusChanged} color="#ea580c" />
              </div>
              <div className="flex gap-1 mt-4 flex-wrap">
                {['all', 'new_in_v2', 'resolved_in_v2', 'status_changed', 'persistent'].map((f) => (
                  <button key={f} onClick={() => setFilter(f)} className={`text-xs px-2 py-1 rounded-full border ${filter === f ? 'bg-slate-900 text-white' : 'bg-white'}`}>
                    {f === 'all' ? 'Todas' : DIFF_LABEL[f].t}
                  </button>
                ))}
              </div>
              <div className="max-h-96 overflow-auto mt-2 border rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 sticky top-0">
                    <tr className="text-left text-slate-500">
                      <th className="p-2">Cambio</th><th>Test</th><th>Interferencia</th><th>Estado</th><th>Elemento 1</th><th>Elemento 2</th><th>Ubicación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 1000).map((d) => (
                      <tr key={d.testName + d.key} className="border-t">
                        <td className="p-2"><span className={`px-1.5 py-0.5 rounded font-semibold ${DIFF_LABEL[d.diffType].c}`}>{DIFF_LABEL[d.diffType].t}</span></td>
                        <td>{d.testName}</td>
                        <td className="font-semibold">{d.name}</td>
                        <td>{d.v1Status ?? '—'} → {d.v2Status ?? '—'}</td>
                        <td className="max-w-[180px] truncate" title={d.item1Name}>{d.item1Name}</td>
                        <td className="max-w-[180px] truncate" title={d.item2Name}>{d.item2Name}</td>
                        <td>{d.gridLocation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 1000 && <div className="p-2 text-xs text-slate-500">Mostrando 1000 de {rows.length}. Descarga el PDF para el listado completo.</div>}
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
