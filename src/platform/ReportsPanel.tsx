import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useProject } from './ProjectShell';
import { fetchAll, listComments, listTracking, loadProjectClashes, loadRoundTests, loadRoundXmlSources, saveRoundXmlSources } from './api';
import { buildWebToXml } from './webToXml';
import { extCode, listExtras, signedImages } from './extraordinaries';
import { BcfPanel } from './BcfPanel';
import { exportRoundBcf } from './bcf';
import { WebToXmlPreview, type WebXmlData } from './WebToXmlPreview';
import { clashMatchKey } from './clashKey';
import { supabase } from './supabase';
import type { ClashTest } from '../types';
import type { ClashLite, Tracking } from './types';
import { memberKey, memberLabel } from './types';
import { Empty, inputCls } from './ui';
import { ExecutiveReportDocument } from '../components/PdfReportModal';
import { generateNavisworksWordReport } from '../utils/generateWordReport';
import { STATUS_COLORS } from '../App';
import { buildSeries } from './TrackingPanel';
import {
  PAPERS,
  paperCss,
  paperPx,
  type PaperId,
  type ReportMeta,
  type ReportModel,
  type AssignRow,
  buildAssignmentsModel,
  buildExtraordinariosModel,
  type ExtraRow,
  buildComparisonModel,
  buildExecutiveModel,
  buildTrackingModel,
  buildListModel,
  filterList,
  ListReportDocument,
  type ListConfig,
  ReportDocument,
} from './reportDocs';
import { generateClashSnapshotSvg } from '../utils/imageMatcher';
import { downloadCsv, downloadExcel, downloadWord, printReport } from './reportExport';
import { paginate } from './paginate';
import { makeIsoView, type IsoView } from './isoSnapshot';
import { FileText, ListChecks, Loader2, Printer, Download } from 'lucide-react';

const PDF_STATUS: Record<string, { hex: string; bg: string; text: string; label: string }> = Object.fromEntries(
  Object.entries(STATUS_COLORS).map(([k, v]) => [k, { hex: v.hex, bg: v.bg, text: v.text, label: k.charAt(0).toUpperCase() + k.slice(1) }])
);

type ReportType = 'ejecutivo' | 'comparativa' | 'asignaciones' | 'extraordinarios' | 'seguimiento' | 'lista' | 'webxml' | 'bcf';
type FileType = 'pdf' | 'word' | 'excel' | 'csv';
const REPORT_LABEL: Record<ReportType, string> = {
  ejecutivo: 'Reporte ejecutivo',
  comparativa: 'Comparativa de versiones',
  asignaciones: 'Asignaciones',
  extraordinarios: 'Extraordinarios',
  seguimiento: 'Seguimiento',
  lista: 'Lista de Reporte',
  webxml: 'Web to XML',
  bcf: 'BCF (BIMcollab · ACC · Solibri)',
};
const FILE_LABEL: Record<FileType, string> = { pdf: 'PDF', word: 'Word', excel: 'Excel', csv: 'CSV' };

const labelCls = 'block text-[11px] font-semibold text-slate-600 mb-1';
const box = 'bg-white rounded-xl border border-slate-200 shadow-sm p-3';

export function ReportsPanel() {
  const { project, rounds, members, userName, toast, canEdit } = useProject();
  const last = rounds[rounds.length - 1];
  const [meta, setMeta] = useState<ReportMeta>({
    projectName: project.name,
    coordinatorName: userName || 'Coordinador BIM',
    companyName: 'BIM Loading',
    reportDate: new Date().toISOString().slice(0, 10),
  });
  const [roundId, setRoundId] = useState(last?.id ?? '');
  const [baseId, setBaseId] = useState(rounds.length > 1 ? rounds[rounds.length - 2].id : '');
  const [type, setType] = useState<ReportType>('ejecutivo');
  const [file, setFile] = useState<FileType>('pdf');
  const [paper, setPaper] = useState<PaperId>('carta');
  const [busy, setBusy] = useState(false);
  const [listCfg, setListCfg] = useState<ListConfig>({ assignee: 'All', status: 'All', images: true, comments: true });

  // las rondas pueden llegar después de abrir la pestaña
  useEffect(() => {
    if (!rounds.length) return;
    if (!rounds.some((r) => r.id === roundId)) setRoundId(rounds[rounds.length - 1].id);
    if (!baseId && rounds.length > 1) setBaseId(rounds[rounds.length - 2].id);
  }, [rounds]);
  useEffect(() => {
    if (project.name && meta.projectName === '') setMeta((m) => ({ ...m, projectName: project.name }));
  }, [project.name]);

  const round = rounds.find((r) => r.id === roundId);
  const base = rounds.find((r) => r.id === baseId);

  // ------------------------------------------------ datos
  const testsCache = useRef(new Map<string, ClashTest[]>());
  const [tests, setTests] = useState<ClashTest[] | null>(null);
  const [baseTests, setBaseTests] = useState<ClashTest[] | null>(null);
  const [assign, setAssign] = useState<AssignRow[] | null>(null);
  const [extras, setExtras] = useState<ExtraRow[] | null>(null);
  const [extAll, setExtAll] = useState(false); // false = solo la ronda elegida
  const [extImgs, setExtImgs] = useState(true);
  const [trk, setTrk] = useState<{ clashes: ClashLite[]; tracking: Tracking[] } | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [web, setWeb] = useState<WebXmlData | null>(null);
  const [webVer, setWebVer] = useState(0);

  const getTests = async (id: string) => {
    if (testsCache.current.has(id)) return testsCache.current.get(id)!;
    const r = rounds.find((x) => x.id === id)!;
    const t = await loadRoundTests(r);
    testsCache.current.set(id, t);
    return t;
  };

  useEffect(() => {
    if (!round) return;
    let alive = true;
    setLoadErr('');
    (async () => {
      try {
        if (type === 'ejecutivo' || type === 'comparativa' || type === 'lista') {
          setTests(null);
          const t = await getTests(round.id);
          if (alive) setTests(t);
        }
        if (type === 'comparativa' && base) {
          setBaseTests(null);
          const t = await getTests(base.id);
          if (alive) setBaseTests(t);
        }
        if (type === 'asignaciones') {
          setAssign(null);
          const [data, tr] = await Promise.all([
            fetchAll<any>((a, b) =>
              supabase
                .from('clashes')
                .select('clash_key,test_name,status,discipline1,discipline2,grid_location,name:data->>name,item1:data->item1->>itemName,item2:data->item2->>itemName')
                .eq('round_id', round.id)
                .order('test_name')
                .order('seq')
                .range(a, b)
            ),
            listTracking(project.id),
          ]);
          const tm = new Map(tr.map((x) => [x.clash_key, x]));
          if (alive) setAssign((data as any[]).map((r) => ({ ...r, t: tm.get(r.clash_key) })));
        }
        if (type === 'extraordinarios') {
          setExtras(null);
          const all = await listExtras(project.id);
          const sel = extAll ? all : all.filter((x) => x.round_id === round.id);
          const imgs = await signedImages(sel.map((x) => x.image_path!).filter(Boolean));
          if (alive)
            setExtras(
              sel.map((x) => ({
                code: extCode(x.number),
                number: x.number,
                round_number: x.round_number,
                clash_name: x.clash_name,
                test_name: x.test_name,
                img: x.image_path ? imgs.get(x.image_path) : undefined,
                status: x.clash_data?.status,
                grid: x.clash_data?.gridLocation,
                distance: x.clash_data?.distance,
                e1: x.clash_data?.item1?.elementId,
                n1: x.clash_data?.item1?.itemName,
                e2: x.clash_data?.item2?.elementId,
                n2: x.clash_data?.item2?.itemName,
                annotations: (x.annotations ?? []).map((a) => ({ n: a.n, status: a.status, comment: a.comment, author: a.author })),
                tracking_status: x.tracking_status,
                priority: x.priority,
                responsible_email: x.responsible_email,
                responsible_discipline: x.responsible_discipline,
                due_date: x.due_date,
                created_by_name: x.created_by_name,
                created_at: x.created_at,
              }))
            );
        }
        if (type === 'webxml') {
          setWeb(null);
          // siempre datos frescos: incluye lo editado en Asignaciones y Clash Detective
          const [t, src, cm] = await Promise.all([loadRoundTests(round), loadRoundXmlSources(project.id, round.id), listComments(project.id)]);
          testsCache.current.set(round.id, t);
          const ck = new Map<string, number>();
          cm.forEach((c) => ck.set(c.clash_key, (ck.get(c.clash_key) ?? 0) + 1));
          if (alive) setWeb({ tests: t, commentsByKey: ck, sources: src });
        }
        if (type === 'seguimiento') {
          setTrk(null);
          const [c, t] = await Promise.all([loadProjectClashes(project.id), listTracking(project.id)]);
          if (alive) setTrk({ clashes: c, tracking: t });
        }
      } catch (e: any) {
        if (alive) setLoadErr(e?.message ?? String(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [type, roundId, baseId, rounds.length, webVer, extAll]);

  const memberName = (email?: string | null) => {
    if (!email) return '';
    const m = members.find((x) => memberKey(x) === email);
    return m ? memberLabel(m) : email.split('@')[0];
  };

  const model: ReportModel | null = useMemo(() => {
    if (!round) return null;
    try {
      if (type === 'ejecutivo') return tests ? buildExecutiveModel(tests, round) : null;
      if (type === 'comparativa') return tests && baseTests && base ? buildComparisonModel({ round: base, tests: baseTests }, { round, tests }) : null;
      if (type === 'asignaciones') return assign ? buildAssignmentsModel(round, assign, memberName) : null;
      if (type === 'extraordinarios') return extras ? buildExtraordinariosModel(extAll ? 'Todas las rondas' : `R${round.number} · ${round.name}`, extras, memberName, extImgs) : null;
      if (type === 'lista') return tests ? buildListModel(round, tests.length === 1 ? tests[0].name : `${tests.length} tests`, filterList(tests.flatMap((t) => t.results), listCfg), listCfg) : null;
      if (type === 'seguimiento') {
        if (!trk) return null;
        const series = buildSeries(rounds, trk.clashes);
        const keys = [...new Set(trk.clashes.filter((c) => c.round_id === round.id).map((c) => c.clash_key))];
        return buildTrackingModel(round, rounds, series, keys, trk.tracking);
      }
    } catch (e) {
      console.error(e);
    }
    return null;
  }, [type, round, base, tests, baseTests, assign, extras, extImgs, extAll, trk, members, listCfg]);

  // ------------------------------------------------ vista previa a escala
  const pageW = paperPx(paper);
  const areaRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<HTMLDivElement>(null);
  const [areaW, setAreaW] = useState(900);
  useLayoutEffect(() => {
    if (!areaRef.current) return;
    const ro = new ResizeObserver(([e]) => setAreaW(e.contentRect.width));
    ro.observe(areaRef.current);
    return () => ro.disconnect();
  }, [rounds.length]);
  const zoom = Math.min(1, (areaW - 32) / pageW);

  // vista isométrica del modelo (reporte ejecutivo)
  const [iso, setIso] = useState<IsoView | null>(null);
  const [isoNote, setIsoNote] = useState('');
  useEffect(() => {
    setIso(null);
    setIsoNote('');
    if (type !== 'ejecutivo' || !tests || !round) return;
    let alive = true;
    let last = 0;
    makeIsoView(round, tests, paperPx(paper) - 80, (m) => {
      const now = Date.now();
      if (alive && now - last > 1500) {
        last = now;
        setIsoNote(`Preparando la vista isométrica: ${m}`);
      }
    })
      .then((v) => {
        if (!alive) return;
        setIso(v);
        setIsoNote(v ? '' : 'Esta ronda no tiene modelos en la nube para generar la vista isométrica (agrégalos en Rondas → Modelos).');
      })
      .catch((e) => alive && setIsoNote(`No se pudo generar la vista isométrica: ${e?.message ?? e}`));
    return () => {
      alive = false;
    };
  }, [type, tests, roundId, paper]);

  const isLista = type === 'lista';
  const ready = type === 'bcf' ? !!round : type === 'webxml' ? !!web : type === 'ejecutivo' ? !!tests : !!model;
  const listAll = useMemo(() => (tests ?? []).flatMap((t) => t.results), [tests]);
  const listAssignees = useMemo(() => [...new Set(listAll.map((c) => c.assignedTo?.trim() || 'Sin Asignar'))].sort(), [listAll]);
  const pageH = Math.round(PAPERS[paper].h * 96);
  const narrow = pageW - 80 < 768;
  const pagesRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState(0);
  // repartir el documento en hojas cada vez que cambia algo (espera a que las gráficas se dibujen)
  useEffect(() => {
    if (!ready) return;
    setPages(0);
    let cancel = false;
    const t = setTimeout(async () => {
      await (document as any).fonts?.ready;
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      if (cancel || !docRef.current || !pagesRef.current) return;
      const n = paginate(docRef.current, pagesRef.current, {
        pageW,
        pageH,
        margin: 40,
        footerLeft: `${meta.companyName} · ${REPORT_LABEL[type]}${round ? ` · R${round.number}` : ''}`,
        narrow,
      });
      setPages(n);
    }, 450);
    return () => {
      cancel = true;
      clearTimeout(t);
    };
  }, [ready, type, model, tests, meta, paper, listCfg, iso, isoNote]);
  const needsBase = type === 'comparativa' && !base;
  const fileBase = `${REPORT_LABEL[type].replace(/\s+/g, '_')}_${(project.code || project.name).replace(/[^\w.-]+/g, '_')}_R${round?.number ?? ''}${type === 'comparativa' && base ? `_vs_R${base.number}` : ''}`;

  const run = async () => {
    if (!ready || !round) return;
    setBusy(true);
    try {
      if (type === 'bcf') {
        const [t, cm, tr] = await Promise.all([getTests(round.id), listComments(project.id), listTracking(project.id)]);
        const { blob, topics } = await exportRoundBcf({ projectName: project.name, projectId: project.id, round, tests: t, comments: cm, tracking: tr, author: userName });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `BCF_${(project.code || project.name).replace(/[^\w.-]+/g, '_')}_R${round.number}.bcfzip`;
        a.click();
        toast.ok(`BCF generado con ${topics} incidencias.`);
        return;
      }
      if (type === 'webxml') {
        if (!web) return;
        const cm = await listComments(project.id);
        const res = buildWebToXml(web.tests, cm, web.sources.map((s) => s.text), round.name);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([res.xml], { type: 'text/xml;charset=utf-8' }));
        a.download = `WebToXML_${(project.code || project.name).replace(/[^\w.-]+/g, '_')}_R${round.number}.xml`;
        a.click();
        toast.ok(res.fromOriginal ? `XML generado sobre el original: ${res.matched} interferencias actualizadas${res.added ? `, ${res.added} agregadas` : ''}.` : `XML reconstruido con ${res.total} interferencias.`);
        return;
      }
      if (file === 'pdf') {
        if (pagesRef.current && pages) await printReport(pagesRef.current, paper, fileBase);
      } else if (file === 'word') {
        if (type === 'ejecutivo' && tests)
          generateNavisworksWordReport({ ...meta, tests, statusColors: PDF_STATUS, pageSize: paperCss(paper) });
        else if (model) downloadWord(model, meta, paper, fileBase);
      } else if (file === 'excel' && model) downloadExcel(model, meta, fileBase);
      else if (file === 'csv' && model) downloadCsv(model, fileBase);
    } catch (e) {
      toast.err(e);
    } finally {
      setBusy(false);
    }
  };

  if (!rounds.length)
    return (
      <div className="max-w-3xl mx-auto p-6">
        <div className="bg-white rounded-xl border">
          <Empty icon={<FileText className="w-12 h-12" />} title="Sin rondas para reportar">Carga una ronda en «Rondas» para generar reportes.</Empty>
        </div>
      </div>
    );

  const field = (label: string, el: React.ReactNode) => (
    <div>
      <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">{label}</label>
      {el}
    </div>
  );
  const metaInput = (k: keyof ReportMeta, typeAttr = 'text') => (
    <input
      type={typeAttr}
      value={meta[k]}
      onChange={(e) => setMeta({ ...meta, [k]: e.target.value })}
      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-semibold text-sm focus:bg-white focus:outline-blue-500"
    />
  );

  return (
    <div className="max-w-[1500px] mx-auto p-4 sm:p-6 flex flex-col gap-4">
      {/* Datos del encabezado */}
      <div className={`${box} grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3`}>
        {field('Proyecto', metaInput('projectName'))}
        {field('Coordinador BIM', metaInput('coordinatorName'))}
        {field('Empresa / Organización', metaInput('companyName'))}
        {field('Fecha de emisión', metaInput('reportDate', 'date'))}
      </div>

      {/* Selectores + Imprimir */}
      <div className="flex flex-wrap items-stretch gap-3">
        <div className={`${box} flex-1 min-w-[220px]`}>
          <label className={labelCls}>{type === 'comparativa' ? 'Ronda (versión nueva)' : 'Ronda'}</label>
          <select className={inputCls} value={roundId} onChange={(e) => setRoundId(e.target.value)}>
            {[...rounds].reverse().map((r) => (
              <option key={r.id} value={r.id}>R{r.number} · {r.name} ({r.stats.total})</option>
            ))}
          </select>
          {type === 'comparativa' && (
            <>
              <label className={labelCls + ' mt-2'}>Comparar con (versión anterior)</label>
              <select className={inputCls} value={baseId} onChange={(e) => setBaseId(e.target.value)}>
                <option value="">— Elegir ronda —</option>
                {[...rounds].reverse().filter((r) => r.id !== roundId).map((r) => (
                  <option key={r.id} value={r.id}>R{r.number} · {r.name} ({r.stats.total})</option>
                ))}
              </select>
            </>
          )}
        </div>
        <div className={`${box} flex-1 min-w-[200px]`}>
          <label className={labelCls}>Tipo de reporte</label>
          <select className={inputCls} value={type} onChange={(e) => setType(e.target.value as ReportType)}>
            {(Object.keys(REPORT_LABEL) as ReportType[]).map((k) => <option key={k} value={k}>{REPORT_LABEL[k]}</option>)}
          </select>
        </div>
        <div className={`${box} flex-1 min-w-[160px]`}>
          <label className={labelCls}>Tipo de archivo</label>
          {type === 'bcf' ? (
            <select className={inputCls} value="bcf" disabled><option value="bcf">BCF 2.1 (.bcfzip)</option></select>
          ) : type === 'webxml' ? (
            <select className={inputCls} value="xml" disabled><option value="xml">XML (Navisworks)</option></select>
          ) : (
            <select className={inputCls} value={file} onChange={(e) => setFile(e.target.value as FileType)}>
              {(Object.keys(FILE_LABEL) as FileType[]).map((k) => <option key={k} value={k}>{FILE_LABEL[k]}</option>)}
            </select>
          )}
        </div>
        <div className={`${box} flex-1 min-w-[200px]`}>
          <label className={labelCls}>Formato</label>
          <select className={inputCls} value={paper} onChange={(e) => setPaper(e.target.value as PaperId)} disabled={file === 'excel' || file === 'csv' || type === 'webxml' || type === 'bcf'}>
            {(Object.keys(PAPERS) as PaperId[]).map((k) => <option key={k} value={k}>{PAPERS[k].label}</option>)}
          </select>
        </div>
        <button
          onClick={run}
          disabled={!ready || busy || needsBase || (type !== 'webxml' && type !== 'bcf' && file === 'pdf' && !pages)}
          className="min-w-[200px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-2xl font-semibold px-6 flex items-center justify-center gap-3 shadow-md transition"
          title={type === 'webxml' ? 'Descarga el XML de Clash Detective con los cambios de la plataforma' : file === 'pdf' ? 'Abre el diálogo de impresión: elige tu impresora o «Guardar como PDF»' : `Descarga el reporte en ${FILE_LABEL[file]}`}
        >
          {busy ? <Loader2 className="w-6 h-6 animate-spin" /> : type !== 'webxml' && type !== 'bcf' && file === 'pdf' ? <Printer className="w-6 h-6" /> : <Download className="w-6 h-6" />}
          {type === 'bcf' ? 'Generar BCF' : type === 'webxml' ? 'Generar XML' : file === 'pdf' ? 'Imprimir' : `Generar ${FILE_LABEL[file]}`}
        </button>
      </div>

      {type === 'extraordinarios' && (
        <div className={`${box} flex flex-wrap items-center gap-5 text-xs`}>
          <label className="flex items-center gap-2 font-semibold text-slate-700">
            <input type="radio" checked={!extAll} onChange={() => setExtAll(false)} /> Solo la ronda elegida
          </label>
          <label className="flex items-center gap-2 font-semibold text-slate-700">
            <input type="radio" checked={extAll} onChange={() => setExtAll(true)} /> Todas las rondas
          </label>
          <label className="flex items-center gap-2 font-semibold text-slate-700">
            <input type="checkbox" checked={extImgs} onChange={(e) => setExtImgs(e.target.checked)} /> Incluir fichas con snapshot
          </label>
          {extras && <span className="text-slate-500">{extras.length} extraordinario(s)</span>}
        </div>
      )}

      {isLista && (
        <div className={`${box} flex flex-wrap items-end gap-4 text-xs`}>
          <div className="min-w-[220px]">
            <label className={labelCls}>Filtrar por «Assigned to» (responsable)</label>
            <select className={inputCls} value={listCfg.assignee} onChange={(e) => setListCfg({ ...listCfg, assignee: e.target.value })}>
              <option value="All">Todos los responsables ({listAll.length} conflictos)</option>
              {listAssignees.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
          <div className="min-w-[200px]">
            <label className={labelCls}>Filtrar por estatus de conflicto</label>
            <select className={inputCls} value={listCfg.status} onChange={(e) => setListCfg({ ...listCfg, status: e.target.value })}>
              <option value="All">Todos los estatus</option>
              <option value="new">Nuevo (New)</option>
              <option value="active">Activo (Active)</option>
              <option value="reviewed">Revisado (Reviewed)</option>
              <option value="approved">Aprobado (Approved)</option>
              <option value="resolved">Resuelto (Resolved)</option>
            </select>
          </div>
          <label className="flex items-center gap-2 font-semibold text-slate-700 pb-2">
            <input type="checkbox" checked={listCfg.images} onChange={(e) => setListCfg({ ...listCfg, images: e.target.checked })} /> Incluir imagen vinculada al clash
          </label>
          <label className="flex items-center gap-2 font-semibold text-slate-700 pb-2">
            <input type="checkbox" checked={listCfg.comments} onChange={(e) => setListCfg({ ...listCfg, comments: e.target.checked })} /> Incluir columna de comentarios
          </label>
          <span className="ml-auto pb-2 font-semibold text-blue-700">{filterList(listAll, listCfg).length} conflicto(s) en la lista</span>
        </div>
      )}

      {type === 'bcf' ? (
        round ? <BcfPanel round={round} getTests={getTests} /> : null
      ) : type === 'webxml' ? (
        loadErr ? (
          <div className="p-10 text-center text-red-600 text-sm">{loadErr}</div>
        ) : !web ? (
          <div className="p-10 flex justify-center items-center gap-2 text-slate-500 text-sm"><Loader2 className="w-5 h-5 animate-spin" /> Leyendo la ronda…</div>
        ) : (
          <WebToXmlPreview
            data={web}
            keyOf={clashMatchKey}
            canEdit={canEdit}
            onAttach={async (fs) => {
              if (!round) return;
              try {
                await saveRoundXmlSources(project.id, round.id, fs);
                toast.ok('XML original guardado para esta ronda.');
                setWebVer((v) => v + 1);
              } catch (e) {
                toast.err(e);
              }
            }}
          />
        )
      ) : (<>
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 -mt-1">
        <span>
          Vista previa: {REPORT_LABEL[type]} · {PAPERS[paper].label} · {pages ? `${pages} hoja${pages > 1 ? 's' : ''}` : '…'} · escala {Math.round(zoom * 100)}%{file === 'excel' || file === 'csv' ? ` · ${FILE_LABEL[file]} no usa tamaño de papel` : ''}
        </span>
      </div>

      {/* Vista previa */}
      <div ref={areaRef} className="rounded-xl border border-slate-300 bg-slate-200/70 p-4 overflow-auto max-h-[calc(100vh-330px)] min-h-[420px]">
        {loadErr ? (
          <div className="p-10 text-center text-red-600 text-sm">{loadErr}</div>
        ) : needsBase ? (
          <div className="p-10 text-center text-slate-500 text-sm">Elige la ronda con la que quieres comparar (versión anterior).</div>
        ) : !ready ? (
          <div className="p-10 flex justify-center items-center gap-2 text-slate-500 text-sm"><Loader2 className="w-5 h-5 animate-spin" /> Preparando la vista previa…</div>
        ) : (
          <>
            {pages === 0 && (
              <div className="p-10 flex justify-center items-center gap-2 text-slate-500 text-sm"><Loader2 className="w-5 h-5 animate-spin" /> Acomodando el reporte en hojas…</div>
            )}
            {/* hojas paginadas (vista previa = impresión) */}
            <div className="mx-auto" style={{ width: pageW * zoom }}>
              <div style={{ zoom }}>
                <div ref={pagesRef} className="rp-pages flex flex-col gap-6 [&_.rp-sheet]:shadow-lg [&_.rp-sheet]:border [&_.rp-sheet]:border-slate-300" />
              </div>
            </div>
            {/* documento fuente (oculto) que se reparte en hojas */}
            <div aria-hidden style={{ position: 'fixed', left: -100000, top: 0, visibility: 'hidden', pointerEvents: 'none' }} className={narrow ? 'rp-narrow' : ''}>
              {narrow && <style>{`.rp-narrow .md\\:grid-cols-12{grid-template-columns:minmax(0,1fr)!important}.rp-narrow [class*="md:col-span"]{grid-column:auto!important}`}</style>}
              <div ref={docRef}>
                {type === 'ejecutivo' && tests ? (
                  <ExecutiveReportDocument {...meta} tests={tests} statusColors={PDF_STATUS} pageWidth={pageW} isoView={iso} isoNote={isoNote} />
                ) : isLista && model ? (
                  <ListReportDocument model={model} meta={meta} pageWidth={pageW} list={filterList(listAll, listCfg)} cfg={listCfg} imgOf={(c) => c.imageUrl || generateClashSnapshotSvg(c)} />
                ) : model ? (
                  <ReportDocument model={model} meta={meta} pageWidth={pageW} />
                ) : null}
              </div>
            </div>
          </>
        )}
      </div>
      </>)}
    </div>
  );
}
