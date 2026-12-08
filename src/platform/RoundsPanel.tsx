import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useProject } from './ProjectShell';
import { CLOUD_LIMIT, deleteRound, recoverRoundGroups, loadRoundTests, MODEL_FILE_RE, replaceRoundReport, saveRound, saveRoundXmlSources, setRoundModels, uploadRoundModels, VIEWABLE_RE } from './api';
import { guessDiscipline } from './clashKey';
import { ArchiveCard, useArchive } from './ArchiveCard';
import { ensurePermission, roundFolderName, safeName, writeRoundArchive } from './archive';
import type { Round } from './types';
import { parseNavisworksXML } from '../utils/xmlParser';
import { applyImagesToTests, buildImageMap, type ImageMap } from '../utils/imageMatcher';
import type { ClashTest } from '../types';
import { Button, Card, Empty, Field, inputCls, Modal, Progress } from './ui';
import { navigate } from './PlatformApp';
import { ChevronDown, ChevronRight, Loader2, Pencil, FileCode2, FolderOpen, FolderTree, Layers, Plus, Search, Trash2, Upload, Cloud, Box, Image as ImageIcon, RefreshCw, MoreHorizontal } from 'lucide-react';
import { resolveClashImage } from '../utils/imageMatcher';
import { supabase } from './supabase';
import { fetchAll } from './api';
import type { RoundModel } from './types';

export function RoundsPanel() {
  const { project, rounds, reloadRounds, canCoordinate, toast } = useProject();
  const [groupsBusy, setGroupsBusy] = useState('');
  const [open, setOpen] = useState(false);
  const archive = useArchive();
  const [exporting, setExporting] = useState<{ id: string; msg: string } | null>(null);
  const [xmlFor, setXmlFor] = useState<Round | null>(null);
  const [modelsFor, setModelsFor] = useState<Round | null>(null);

  const exportRound = async (r: Round) => {
    if (!archive.handle) return;
    if (!(await ensurePermission(archive.handle, true))) return toast.err('No se concedió permiso para escribir en la carpeta.');
    try {
      setExporting({ id: r.id, msg: 'Leyendo ronda…' });
      const tests = await loadRoundTests(r);
      const images: { name: string; blob: Blob }[] = [];
      const flat = tests.flatMap((t) => t.results).filter((c) => c.hasCustomImage && c.imageUrl);
      for (let i = 0; i < flat.length; i++) {
        const c = flat[i];
        try {
          const blob = await (await fetch(c.imageUrl!)).blob();
          images.push({ name: c.imageName || `${c.guid}.jpg`, blob });
        } catch {
          /* imagen no disponible */
        }
        if (i % 10 === 0) setExporting({ id: r.id, msg: `Descargando capturas ${i + 1}/${flat.length}…` });
      }
      const path = await writeRoundArchive(archive.handle, {
        round: r,
        projectName: project.name,
        images,
        tests,
        onProgress: (msg) => setExporting({ id: r.id, msg }),
      });
      toast.ok(`Ronda R${r.number} guardada en ${archive.handle.name}\\${path}`);
    } catch (e) {
      toast.err(e);
    } finally {
      setExporting(null);
    }
  };

  const [viewBy, setViewBy] = useState<'ronda' | 'test'>(() => { try { return (localStorage.getItem('roundsViewBy') as 'ronda' | 'test') || 'test'; } catch { return 'ronda'; } });
  const changeView = (v: 'ronda' | 'test') => { setViewBy(v); try { localStorage.setItem('roundsViewBy', v); } catch { /* */ } };
  const [testRows, setTestRows] = useState<{ round_id: string; name: string; summary: any; sort_order: number; round_seq: number | null }[] | null>(null);
  const [closedTests, setClosedTests] = useState<Set<string>>(new Set());
  const roundsKey = rounds.map((r) => r.id + ':' + r.stats.total).join(',');
  useEffect(() => {
    if (!rounds.length) return;
    let alive = true;
    setTestRows(null);
    fetchAll<{ round_id: string; name: string; summary: any; sort_order: number; round_seq: number | null }>((a, b) =>
      supabase.from('clash_tests').select('round_id,name,summary,sort_order,round_seq').eq('project_id', project.id).order('round_id').order('sort_order').range(a, b)
    )
      .then((rows) => alive && setTestRows(rows))
      .catch((e) => { if (alive) { setTestRows([]); toast.err(e); } });
    return () => { alive = false; };
  }, [roundsKey, project.id]);
  /** Test → rondas en las que aparece (en orden de ronda) */
  const byTest = useMemo(() => {
    if (!testRows) return [];
    const rById = new Map(rounds.map((r) => [r.id, r]));
    const groups = new Map<string, { name: string; order: number; items: { round: Round; s: any; seq: number }[] }>();
    testRows.forEach((t) => {
      const r = rById.get(t.round_id);
      if (!r) return;
      const key = (t.name || 'Sin nombre').trim().toLowerCase();
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { name: (t.name || 'Sin nombre').trim(), order: t.sort_order ?? 0, items: [] }));
      g.order = Math.min(g.order, t.sort_order ?? 0);
      g.items.push({ round: r, s: t.summary ?? {}, seq: t.round_seq ?? 0 });
    });
    const out = [...groups.values()];
    out.forEach((g) => g.items.sort((a, b) => (a.seq || 1e9) - (b.seq || 1e9) || a.round.number - b.round.number));
    out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'es'));
    return out;
  }, [testRows, rounds]);
  const num = (v: any) => (typeof v === 'number' ? v : Number(v) || 0);

  /** Nombre personalizado de la ronda (p. ej. «ESTRUCTURA VS ELÉCTRICA · entrega 2»). */
  /** «R2» dentro del test, o «#5» (número general) si no se sabe el test. */
  const labelOf = (r: Round, test?: string) => {
    const seq = test ? testRows?.find((t) => t.round_id === r.id && t.name.trim().toLowerCase() === test.trim().toLowerCase())?.round_seq : null;
    return seq ? `R${seq}` : `#${r.number}`;
  };
  const [nameDlg, setNameDlg] = useState<{ round: Round; label: string; test?: string } | null>(null);
  const [delDlg, setDelDlg] = useState<{ round: Round; label: string; test?: string } | null>(null);
  const renameRound = (r: Round, test?: string) => setNameDlg({ round: r, label: labelOf(r, test), test });
  const saveName = async (r: Round, label: string, name: string) => {
    const { error } = await supabase.from('rounds').update({ name: name.slice(0, 200) }).eq('id', r.id);
    if (error) throw error;
    await reloadRounds();
    toast.ok(`${label} ahora se llama «${name}».`);
  };
  const nameCell = (r: Round, test?: string) => (
    <div className="flex items-center gap-1.5 group">
      <span className="font-semibold">{r.name}</span>
      {canCoordinate && (
        <button onClick={() => renameRound(r, test)} title="Cambiar el nombre de la ronda" className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 opacity-60 group-hover:opacity-100">
          <Pencil className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );

  // ---- Sincronizar: la plataforma pide a Navisworks aplicar su información (Assigned To, Status, Priority…)
  type SyncReq = { id: string; round_id: string; test_name: string | null; direction: string; requested_name: string | null; created_at: string; applied_at: string | null; applied_name: string | null };
  const [syncs, setSyncs] = useState<SyncReq[]>([]);
  const loadSyncs = async () => {
    const { data } = await supabase
      .from('sync_requests')
      .select('id,round_id,test_name,direction,requested_name,created_at,applied_at,applied_name')
      .eq('project_id', project.id)
      .order('created_at', { ascending: false })
      .limit(200);
    setSyncs((data as SyncReq[]) ?? []);
  };
  useEffect(() => {
    loadSyncs();
    const t = setInterval(loadSyncs, 20000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);
  const syncOf = (r: Round, test?: string) =>
    syncs.find((q) => q.round_id === r.id && (!test || !q.test_name || q.test_name.toLowerCase() === test.toLowerCase()));
  const fmt = (d: string) => new Date(d).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
  const [syncFor, setSyncFor] = useState<{ round: Round; test?: string; label: string } | null>(null);
  const requestSync = (r: Round, test?: string) => {
    const seq = test ? testRows?.find((t) => t.round_id === r.id && t.name.trim().toLowerCase() === test.trim().toLowerCase())?.round_seq : null;
    setSyncFor({ round: r, test, label: seq ? `R${seq}` : `#${r.number}` });
  };
  const sendSync = async (r: Round, test?: string) => {
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from('sync_requests').insert({
      project_id: project.id,
      round_id: r.id,
      test_name: test ?? null,
      direction: 'to_navisworks',
      requested_name: (u.user?.user_metadata?.full_name as string) || u.user?.email || null,
    });
    if (error) return toast.err(error);
    await loadSyncs();
  };
  const cancelSync = async (id: string) => {
    const { error } = await supabase.from('sync_requests').delete().eq('id', id).is('applied_at', null);
    if (error) return toast.err(error);
    await loadSyncs();
  };

  // ---------------------------------------------------------------- rediseño de la lista
  type St = { total: number; new: number; active: number; reviewed: number; approved: number; resolved: number };
  const STATUS: { k: keyof Omit<St, 'total'>; label: string; color: string; text: string }[] = [
    { k: 'new', label: 'Nuevas', color: 'bg-red-500', text: 'text-red-600' },
    { k: 'active', label: 'Activas', color: 'bg-sky-500', text: 'text-sky-600' },
    { k: 'reviewed', label: 'Revisadas', color: 'bg-orange-500', text: 'text-orange-600' },
    { k: 'approved', label: 'Aprobadas', color: 'bg-emerald-500', text: 'text-emerald-600' },
    { k: 'resolved', label: 'Resueltas', color: 'bg-amber-400', text: 'text-amber-600' },
  ];
  const fromRound = (r: Round): St => ({ total: num(r.stats.total), new: num(r.stats.new), active: num(r.stats.active), reviewed: num(r.stats.reviewed), approved: num(r.stats.approved), resolved: num(r.stats.resolved) });
  const fromTest = (t: any): St => ({ total: num(t.total), new: num(t.newCount), active: num(t.activeCount), reviewed: num(t.reviewedCount), approved: num(t.approvedCount), resolved: num(t.resolvedCount) });
  const nf = (n: number) => n.toLocaleString('es-MX');

  const [menuFor, setMenuFor] = useState<string | null>(null);
  useEffect(() => {
    if (!menuFor) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e instanceof MouseEvent && (e.target as HTMLElement).closest('[data-round-menu]')) return;
      setMenuFor(null);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [menuFor]);
  const [query, setQuery] = useState('');
  const match = (r: Round, test?: string) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [`r${r.number}`, r.name, r.notes ?? '', r.issued_at ?? '', test ?? ''].some((v) => String(v).toLowerCase().includes(q));
  };

  /** Barra de distribución por estatus + los cinco conteos alineados con el encabezado. */
  const Distribution = ({ s }: { s: St }) => (
    <div className="min-w-0">
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100" role="img" aria-label={STATUS.map((x) => `${x.label} ${s[x.k]}`).join(', ')}>
        {s.total > 0 && STATUS.map((x) => (s[x.k] > 0 ? <div key={x.k} className={x.color} style={{ width: `${(s[x.k] / s.total) * 100}%` }} /> : null))}
      </div>
      <div className="mt-1.5 grid grid-cols-5 text-right text-[10.5px] text-slate-400 lg:hidden">
        {STATUS.map((x) => (
          <span key={x.k}>{x.label}</span>
        ))}
      </div>
      <div className="mt-0.5 grid grid-cols-5 text-right tabular-nums text-[13px] lg:mt-1.5">
        {STATUS.map((x) => (
          <span key={x.k} title={x.label} className={s[x.k] > 0 ? `font-semibold ${x.text}` : 'text-slate-300'}>
            {nf(s[x.k])}
          </span>
        ))}
      </div>
    </div>
  );

  const deleteR = (r: Round, test?: string) => setDelDlg({ round: r, label: labelOf(r, test), test });
  const doDelete = async (r: Round, label: string) => {
    await deleteRound(r.id);
    await reloadRounds();
    toast.ok(`Ronda ${label} «${r.name}» eliminada.`);
  };
  const recoverGroups = async (r: Round) => {
    setGroupsBusy(r.id);
    try {
      const res = await recoverRoundGroups(project.id, r.id);
      if (!res.files) toast.err('Esta ronda no tiene XML original guardado. Usa «Sustituir XML» para volver a cargarlo.');
      else if (!res.groups) toast.ok(`El XML de R${r.number} no tiene grupos de Navisworks.`);
      else toast.ok(`R${r.number}: ${res.groups} grupo(s) recuperado(s) en ${res.updated.toLocaleString('es-MX')} interferencias.`);
    } catch (e) {
      toast.err(e);
    } finally {
      setGroupsBusy('');
    }
  };

  const MenuItem = ({ icon, children, onClick, danger, disabled, hint }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean; hint?: string }) => (
    <button
      role="menuitem"
      disabled={disabled}
      title={hint}
      onClick={() => {
        setMenuFor(null);
        onClick();
      }}
      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] focus:outline-none focus-visible:bg-slate-100 disabled:opacity-50 ${
        danger ? 'text-red-600 hover:bg-red-50' : 'text-slate-700 hover:bg-slate-50'
      }`}
    >
      {icon}
      {children}
    </button>
  );

  const actionsFor = (r: Round, test?: string) => {
    const key = r.id + '|' + (test ?? '');
    const q = syncOf(r, test);
    const pending = q && q.direction === 'to_navisworks' && !q.applied_at;
    const tip = !q
      ? 'Sincronizar con Navisworks: Status, Assigned To, Priority, Description, Approved / Resolved y comentarios'
      : pending
        ? `Pendiente: pedido por ${q.requested_name ?? 'el equipo'} el ${fmt(q.created_at)}. Navisworks lo aplica al tener abierto el «Panel en vivo» o al pulsar «Sincronizar».`
        : `Última sincronización ${q.direction === 'to_navisworks' ? 'plataforma → Navisworks' : 'Navisworks → plataforma'}: ${fmt(q.applied_at!)}${q.applied_name ? ` (${q.applied_name})` : ''}`;
    const btn =
      'inline-flex items-center gap-1.5 h-8 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500';
    const nModels = r.models?.length ?? 0;
    return (
      <div className="flex items-center justify-end gap-1.5">
        {canCoordinate && (
          <button className={btn} title="Modelos de la ronda (IFC, GLB o FBX)" onClick={() => setModelsFor(r)}>
            <Box className="h-4 w-4 text-violet-600" />
            <span className="hidden xl:inline">Modelos</span>
            <span className={`rounded px-1 text-[11px] tabular-nums ${nModels ? 'bg-violet-100 text-violet-700' : 'bg-slate-100 text-slate-400'}`}>{nModels}</span>
          </button>
        )}
        {canCoordinate && (
          <button className={`${btn} ${pending ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100' : ''}`} title={tip} onClick={() => requestSync(r, test)}>
            <RefreshCw className={`h-4 w-4 ${pending ? 'animate-spin text-amber-600' : 'text-emerald-600'}`} style={pending ? { animationDuration: '2.5s' } : undefined} />
            <span className="hidden lg:inline">{pending ? 'Pendiente' : 'Sincronizar'}</span>
          </button>
        )}
        <button
          className="inline-flex items-center gap-1.5 h-8 rounded-md bg-blue-600 px-3 text-[13px] font-semibold text-white shadow-sm hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1"
          title="Abrir la ronda en Clash Detective"
          onClick={() => navigate({ page: 'project', id: project.id, tab: 'detective', arg: r.id })}
        >
          <Search className="h-4 w-4" /> Abrir
        </button>
        {(canCoordinate || archive.handle) && (
          <div className="relative" data-round-menu>
            <button
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              aria-haspopup="menu"
              aria-expanded={menuFor === key}
              title="Más acciones"
              onClick={() => setMenuFor(menuFor === key ? null : key)}
            >
              {exporting?.id === r.id || groupsBusy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
            </button>
            {menuFor === key && (
              <div role="menu" className="absolute right-0 top-9 z-30 w-60 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-xl">
                {canCoordinate && (
                  <MenuItem icon={<FileCode2 className="h-4 w-4 text-blue-600" />} onClick={() => setXmlFor(r)} hint="Sustituir el reporte XML (y sus imágenes) de esta ronda">
                    Sustituir XML
                  </MenuItem>
                )}
                {canCoordinate && (
                  <MenuItem icon={<FolderTree className="h-4 w-4 text-amber-600" />} onClick={() => recoverGroups(r)} disabled={groupsBusy === r.id} hint="Recuperar los grupos de Navisworks desde el XML original guardado">
                    Recuperar grupos
                  </MenuItem>
                )}
                {canCoordinate && (
                  <MenuItem icon={<Pencil className="h-4 w-4 text-slate-500" />} onClick={() => renameRound(r, test)}>
                    Cambiar nombre
                  </MenuItem>
                )}
                {archive.handle && (
                  <MenuItem icon={<Cloud className="h-4 w-4 text-sky-600" />} onClick={() => exportRound(r)} disabled={!!exporting} hint="Guardar resumen, JSON y capturas en la carpeta de OneDrive">
                    Guardar en OneDrive
                  </MenuItem>
                )}
                {canCoordinate && (
                  <>
                    <div className="my-1 border-t border-slate-100" />
                    <MenuItem icon={<Trash2 className="h-4 w-4" />} danger onClick={() => deleteR(r, test)}>
                      Eliminar ronda
                    </MenuItem>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // misma rejilla para encabezado y filas
  const GRID = 'grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 lg:grid-cols-[minmax(200px,1fr)_60px_340px_300px] xl:grid-cols-[minmax(240px,1fr)_72px_380px_360px] lg:items-center';
  const ColumnHeader = () => (
    <div className={`${GRID} hidden lg:grid px-5 py-2 text-[12px] font-medium text-slate-500 border-b border-slate-200 bg-slate-50/60`}>
      <span>Ronda</span>
      <span className="text-right">Total</span>
      <div className="grid grid-cols-5 text-right">
        {STATUS.map((x) => (
          <span key={x.k} className="inline-flex items-center justify-end gap-1 whitespace-nowrap text-[11.5px]">
            <i className={`h-1.5 w-1.5 shrink-0 rounded-full ${x.color}`} />
            {x.label}
          </span>
        ))}
      </div>
      <span />
    </div>
  );
  const RoundRow = ({ r, s, test, indent, label }: { r: Round; s: St; test?: string; indent?: boolean; label: string }) => (
    <div className={`${GRID} px-5 py-3 border-b border-slate-100 last:border-0 hover:bg-slate-50/70 ${indent ? 'lg:pl-11' : ''}`}>
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 inline-flex h-7 min-w-[2.25rem] shrink-0 items-center justify-center rounded-md bg-slate-900 px-1.5 text-[12px] font-bold tabular-nums text-white" title={test ? `Ronda ${label} del test (ronda general #${r.number})` : `Ronda general #${r.number}`}>{label}</span>
        <div className="min-w-0">
          {nameCell(r, test)}
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-slate-500">
            <span className="tabular-nums">{r.issued_at}</span>
            <span className={`rounded px-1.5 py-px text-[11px] font-medium ${r.source === 'web' ? 'bg-violet-50 text-violet-700' : 'bg-slate-100 text-slate-600'}`}>{r.source === 'web' ? 'Web' : 'Navisworks'}</span>
            {!test &&
              (testsOf.get(r.id) ?? []).map((t) => (
                <span key={t.name} className="rounded bg-blue-50 px-1.5 py-px text-[11px] font-medium text-blue-700">
                  {t.name}
                  {t.round_seq ? ` · R${t.round_seq}` : ''}
                </span>
              ))}
            {!test && !testsOf.get(r.id) && <span>{r.stats.tests} {r.stats.tests === 1 ? 'test' : 'tests'}</span>}
            {r.notes && <span className="truncate max-w-[22rem]" title={r.notes}>{r.notes}</span>}
          </div>
        </div>
      </div>
      <div className="row-start-2 col-span-2 flex items-center gap-4 lg:contents">
        <div className="text-right lg:text-right">
          <div className="text-lg font-bold leading-none tabular-nums text-slate-900">{nf(s.total)}</div>
          <div className="mt-0.5 text-[11px] text-slate-400 lg:hidden">total</div>
        </div>
        <div className="flex-1">
          <Distribution s={s} />
        </div>
      </div>
      <div className="row-start-1 col-start-2 lg:row-auto lg:col-auto">{actionsFor(r, test)}</div>
    </div>
  );

  const testsOf = useMemo(() => {
    const m = new Map<string, { name: string; round_seq: number | null }[]>();
    (testRows ?? []).forEach((t) => m.set(t.round_id, [...(m.get(t.round_id) ?? []), { name: t.name, round_seq: t.round_seq }]));
    return m;
  }, [testRows]);
  const latest = [...rounds].sort((a, b) => b.number - a.number)[0];
  const sortedRounds = [...rounds].sort((a, b) => a.number - b.number).filter((r) => match(r));

  return (
    <div className="max-w-7xl mx-auto p-4 sm:p-6 flex flex-col gap-4">
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        {/* encabezado */}
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 pb-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-[17px] font-bold text-slate-900">
              <Layers className="h-5 w-5 text-blue-600" /> Rondas de coordinación
            </h2>
            <p className="mt-1 text-[13px] text-slate-500">
              {rounds.length === 0
                ? 'Aún no hay rondas en este proyecto.'
                : viewBy === 'test' && byTest.length
                  ? `${byTest.length} ${byTest.length === 1 ? 'test' : 'tests'} de coordinación con ${rounds.length} ${rounds.length === 1 ? 'ronda' : 'rondas'} en total. Cada test lleva su propia numeración de rondas.`
                  : `${rounds.length} ${rounds.length === 1 ? 'ronda registrada' : 'rondas registradas'}. La más reciente es la #${latest.number} con ${nf(num(latest.stats.total))} interferencias.`}
            </p>
          </div>
          {canCoordinate && (
            <button
              onClick={() => setOpen(true)}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              <Plus className="h-4 w-4" /> Cargar reporte Navisworks
            </button>
          )}
        </div>
        {/* barra de herramientas */}
        <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50/60 px-5 py-2.5">
          {rounds.length > 0 && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[13px]" role="tablist" aria-label="Agrupar por">
              {(['test', 'ronda'] as const).map((v) => (
                <button
                  key={v}
                  role="tab"
                  aria-selected={viewBy === v}
                  onClick={() => changeView(v)}
                  className={`rounded-md px-3 py-1 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${viewBy === v ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  {v === 'ronda' ? 'Por ronda' : 'Por test'}
                </button>
              ))}
            </div>
          )}
          {rounds.length > 0 && (
            <label className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar ronda o test"
                aria-label="Buscar ronda o test"
                className="h-8 w-56 rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-[13px] focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </label>
          )}
          <div className="ml-auto min-w-0">{archive.ready && <ArchiveCard archive={archive} compact />}</div>
        </div>

        {rounds.length === 0 ? (
          <div className="px-5 pb-6">
            <Empty icon={<Layers className="w-12 h-12" />} title="Sin rondas todavía">
              Cada ronda es una emisión de reportes de interferencias (XML de Navisworks) con sus imágenes y modelos. Con dos o más rondas se activan la comparación y las curvas de seguimiento.
            </Empty>
          </div>
        ) : viewBy === 'test' ? (
          !testRows ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Leyendo tests de las rondas…
            </div>
          ) : (
            <div>
              <ColumnHeader />
              {byTest.map((g) => {
                const items = g.items.filter(({ round }) => match(round, g.name));
                if (!items.length) return null;
                const closed = closedTests.has(g.name);
                const last = g.items[g.items.length - 1];
                const prev = g.items.length > 1 ? g.items[g.items.length - 2] : null;
                const delta = prev ? num(last.s.total) - num(prev.s.total) : 0;
                const max = Math.max(1, ...g.items.map((i) => num(i.s.total)));
                return (
                  <div key={g.name} className="border-b border-slate-200 last:border-0">
                    <button
                      className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 bg-slate-50 px-5 py-2.5 text-left hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                      aria-expanded={!closed}
                      onClick={() =>
                        setClosedTests((s) => {
                          const n = new Set(s);
                          n.has(g.name) ? n.delete(g.name) : n.add(g.name);
                          return n;
                        })
                      }
                    >
                      {closed ? <ChevronRight className="h-4 w-4 text-slate-500" /> : <ChevronDown className="h-4 w-4 text-slate-500" />}
                      <span className="text-[14px] font-semibold text-slate-900">{g.name}</span>
                      <span className="text-[12px] text-slate-500">
                        {g.items.length} {g.items.length === 1 ? 'ronda' : 'rondas'}
                      </span>
                      <span className="ml-auto flex items-center gap-3">
                        {/* evolución del total por ronda */}
                        {g.items.length > 1 && <span className="flex h-6 items-end gap-0.5" title={g.items.map((i) => `R${i.seq || i.round.number}: ${num(i.s.total)}`).join('\n')}>
                          {g.items.map((i) => (
                            <span key={i.round.id} className="w-2 rounded-sm bg-slate-300 last:bg-blue-500" style={{ height: `${Math.max(15, (num(i.s.total) / max) * 100)}%` }} />
                          ))}
                        </span>}
                        <span className="text-[12px] text-slate-600">
                          Última R{last.seq || last.round.number}: <b className="tabular-nums text-slate-900">{nf(num(last.s.total))}</b>
                        </span>
                        {prev && delta !== 0 && (
                          <span className={`rounded px-1.5 py-px text-[11px] font-semibold tabular-nums ${delta < 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`} title={`Respecto a R${prev.seq || prev.round.number}`}>
                            {delta < 0 ? '▼' : '▲'} {nf(Math.abs(delta))}
                          </span>
                        )}
                      </span>
                    </button>
                    {!closed && items.map(({ round: r, s, seq }) => <RoundRow key={r.id} r={r} s={fromTest(s)} test={g.name} indent label={`R${seq || r.number}`} />)}
                  </div>
                );
              })}
              {!byTest.length && <div className="py-8 text-center text-sm text-slate-400">Las rondas no tienen tests registrados.</div>}
            </div>
          )
        ) : (
          <div>
            <ColumnHeader />
            {sortedRounds.map((r) => (
              <RoundRow key={r.id} r={r} s={fromRound(r)} label={`#${r.number}`} />
            ))}
            {!sortedRounds.length && <div className="py-8 text-center text-sm text-slate-400">Ninguna ronda coincide con «{query}».</div>}
          </div>
        )}
      </section>
      {exporting && <div className="text-xs text-sky-700">{exporting.msg}</div>}
      {open && <NewRoundModal archive={archive} onClose={() => setOpen(false)} />}
      {xmlFor && <RoundXmlModal round={xmlFor} onClose={() => setXmlFor(null)} />}
      {modelsFor && <RoundModelsModal round={modelsFor} onClose={() => setModelsFor(null)} />}
      {nameDlg && <RenameRoundModal {...nameDlg} onSave={saveName} onClose={() => setNameDlg(null)} />}
      {delDlg && (
        <DeleteRoundModal
          {...delDlg}
          tests={testsOf.get(delDlg.round.id) ?? []}
          onDelete={doDelete}
          onClose={() => setDelDlg(null)}
        />
      )}
      {syncFor && (
        <SyncModal
          round={syncFor.round}
          label={syncFor.label}
          test={syncFor.test}
          syncs={syncs.filter((q) => q.round_id === syncFor.round.id && (!syncFor.test || !q.test_name || q.test_name.toLowerCase() === syncFor.test.toLowerCase()))}
          reload={loadSyncs}
          onSend={() => sendSync(syncFor.round, syncFor.test)}
          onCancelReq={cancelSync}
          onClose={() => setSyncFor(null)}
        />
      )}
    </div>
  );
}

export function nextRoundNumber(rounds: { number: number }[]) {
  return rounds.reduce((m, r) => Math.max(m, r.number), 0) + 1;
}

function NewRoundModal({ onClose, archive }: { onClose: () => void; archive: ReturnType<typeof useArchive> }) {
  const { project, rounds, reloadRounds, toast } = useProject();
  const num = nextRoundNumber(rounds);
  const [meta, setMeta] = useState({ number: num, name: '', issuedAt: new Date().toISOString().slice(0, 10), notes: '' });
  const [tests, setTests] = useState<ClashTest[]>([]);

  // ---- test de coordinación (primero el test, después la ronda): cada test numera sus rondas R1, R2, R3…
  const NEW = '__nuevo__';
  const [known, setKnown] = useState<{ name: string; seqs: number[] }[]>([]);
  useEffect(() => {
    fetchAll<{ name: string; round_seq: number | null }>((a, b) => supabase.from('clash_tests').select('name,round_seq').eq('project_id', project.id).range(a, b))
      .then((rows) => {
        const m = new Map<string, { name: string; seqs: number[] }>();
        rows.forEach((r) => {
          const n = (r.name || '').trim();
          if (!n || n.startsWith('~')) return;
          const k = n.toLowerCase();
          if (!m.has(k)) m.set(k, { name: n, seqs: [] });
          if (r.round_seq) m.get(k)!.seqs.push(r.round_seq);
        });
        setKnown([...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')));
      })
      .catch(() => setKnown([]));
  }, [project.id]);
  const seqsOf = (name: string) => known.find((k) => k.name.toLowerCase() === name.trim().toLowerCase())?.seqs ?? [];
  const nextSeq = (name: string) => Math.max(0, ...seqsOf(name)) + 1;
  type Assign = { target: string; newName: string; seq: number; seqTouched?: boolean };
  // asignación de cada test del XML (el primero es el que se elige arriba)
  const [assign, setAssign] = useState<Assign[]>([{ target: NEW, newName: '', seq: 1 }]);
  const targetName = (a: Assign) => (a.target === NEW ? a.newName.trim() : a.target);
  const setA = (i: number, patch: Partial<Assign>) =>
    setAssign((prev) => {
      const out = [...prev];
      const cur = { ...(out[i] ?? { target: NEW, newName: '', seq: 1 }), ...patch };
      if (!cur.seqTouched || 'target' in patch || 'newName' in patch) if (!('seq' in patch)) cur.seq = nextSeq(targetName(cur) || '');
      out[i] = cur;
      return out;
    });
  // cuando llegan los tests del XML: cada uno se propone al test existente con su mismo nombre, o como test nuevo
  useEffect(() => {
    setAssign((prev) =>
      tests.map((t, i) => {
        const old = prev[i];
        if (old && (old.target !== NEW || old.newName)) return old;
        const k = known.find((x) => x.name.toLowerCase() === t.name.trim().toLowerCase());
        const target = k ? k.name : NEW;
        const newName = k ? '' : t.name.trim();
        return { target, newName, seq: nextSeq(k ? k.name : newName) };
      }).concat(tests.length ? [] : [prev[0] ?? { target: NEW, newName: '', seq: 1 }])
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tests.length, known.length]);
  const main = assign[0] ?? { target: NEW, newName: '', seq: 1 };
  const autoName = `Ronda ${main.seq}`;
  const roundName = meta.name.trim() || autoName;
  const [imageMap, setImageMap] = useState<ImageMap>({});
  const [files, setFiles] = useState<string[]>([]);
  const [xmlFiles, setXmlFiles] = useState<File[]>([]);
  const [modelFiles, setModelFiles] = useState<File[]>([]);
  const [toArchive, setToArchive] = useState<boolean>(!!archive.handle);
  const [toCloud, setToCloud] = useState(true);
  const modelRef = useRef<HTMLInputElement>(null);
  const modelDirRef = useRef<HTMLInputElement>(null);
  const addModels = (fl: File[]) => {
    const ok = fl.filter((f) => MODEL_FILE_RE.test(f.name));
    setModelFiles((p) => [...p.filter((x) => !ok.some((n) => n.name === x.name)), ...ok]);
  };
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);
  const xmlRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  const [scan, setScan] = useState<{ busy: boolean; info: string; warn: string }>({ busy: false, info: '', warn: '' });

  const handle = async (list: File[] | null) => {
    if (!list || list.length === 0) {
      setScan({ busy: false, info: '', warn: 'No se recibió ningún archivo. Si el navegador preguntó «¿Subir archivos a este sitio?», elige «Subir».' });
      return;
    }
    const arr = list;
    setScan({ busy: true, info: `Leyendo ${arr.length} archivo(s)…`, warn: '' });
    await new Promise((r) => setTimeout(r, 30)); // deja que se dibuje el aviso antes del trabajo pesado
    try {
      const xmls = arr.filter((f) => f.name.toLowerCase().endsWith('.xml'));
      const imgs = arr.filter((f) => /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name));
      const htmls = arr.filter((f) => /\.html?$/i.test(f.name));
      const map = imgs.length ? { ...imageMap, ...buildImageMap(imgs) } : imageMap;
      setImageMap(map);
      const errs: string[] = [];
      const parsed: ClashTest[] = [];
      for (const f of xmls) {
        try {
          const r = parseNavisworksXML(await f.text());
          if (r.error) errs.push(`${f.name}: ${r.error}`);
          else if (!r.tests.length) errs.push(`${f.name}: el XML no contiene tests de Clash Detective.`);
          else parsed.push(...r.tests);
        } catch (e: any) {
          errs.push(`${f.name}: ${e?.message ?? e}`);
        }
      }
      setErrors(errs);
      setFiles((p) => [...p, ...xmls.map((f) => f.name)]);
      setXmlFiles((p) => [...p.filter((x) => !xmls.some((n) => n.name === x.name)), ...xmls]);
      setTests((prev) => {
        const merged = [...prev.filter((t) => !parsed.some((n) => n.name === t.name)), ...parsed];
        return applyImagesToTests(merged, map);
      });
      const info = `Se leyeron ${arr.length} archivo(s): ${xmls.length} XML, ${imgs.length} imagen(es)${htmls.length ? `, ${htmls.length} HTML` : ''}.`;
      let warn = '';
      if (!xmls.length && !tests.length)
        warn = htmls.length
          ? 'La carpeta contiene un reporte HTML pero ningún XML. En Navisworks exporta el reporte con Formato de reporte = «XML» (Clash Detective → pestaña Reporte) y vuelve a seleccionar la carpeta.'
          : 'No se encontró ningún archivo .xml. Exporta el reporte de Clash Detective con Formato = «XML».';
      setScan({ busy: false, info, warn });
    } catch (e: any) {
      setScan({ busy: false, info: '', warn: `Error al leer los archivos: ${e?.message ?? e}` });
    }
  };

  const total = useMemo(() => tests.reduce((s, t) => s + t.results.length, 0), [tests]);
  const withImg = useMemo(() => tests.reduce((s, t) => s + t.results.filter((r) => r.hasCustomImage).length, 0), [tests]);

  return (
    <Modal title="Nueva ronda desde Navisworks" onClose={progress ? () => undefined : onClose} wide>
      <div className="flex flex-col gap-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
          <div className="grid gap-2 md:grid-cols-2">
            <Field label="Test de coordinación">
              <select className={inputCls} value={main.target} onChange={(e) => setA(0, { target: e.target.value, seqTouched: false })}>
                {known.map((k) => (
                  <option key={k.name} value={k.name}>
                    {k.name} · {k.seqs.length} {k.seqs.length === 1 ? 'ronda' : 'rondas'}
                  </option>
                ))}
                <option value={NEW}>＋ Crear test nuevo</option>
              </select>
            </Field>
            {main.target === NEW ? (
              <Field label="Nombre del test nuevo">
                <input className={inputCls} value={main.newName} placeholder="Ej. ESTRUCTURA VS ELECTRICA" onChange={(e) => setA(0, { newName: e.target.value.toUpperCase() })} />
              </Field>
            ) : (
              <div className="flex items-end pb-2 text-xs text-slate-500">
                Rondas existentes: {seqsOf(main.target).sort((a, b) => a - b).map((n) => `R${n}`).join(', ') || 'ninguna'}
              </div>
            )}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-6">
            <Field label="Ronda del test">
              <div className="flex items-center rounded-md border border-slate-300 bg-white focus-within:ring-2 focus-within:ring-blue-500/30">
                <span className="pl-2.5 text-sm font-bold text-slate-500">R</span>
                <input type="number" min={1} className="w-full rounded-md bg-transparent px-1.5 py-2 text-sm focus:outline-none" value={main.seq} onChange={(e) => setA(0, { seq: Math.max(1, +e.target.value || 1), seqTouched: true })} />
              </div>
            </Field>
            <div className="md:col-span-3"><Field label="Nombre de la ronda"><input className={inputCls} value={meta.name} placeholder={autoName} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></Field></div>
            <div className="col-span-2"><Field label="Fecha de emisión"><input type="date" className={inputCls} value={meta.issuedAt} onChange={(e) => setMeta({ ...meta, issuedAt: e.target.value })} /></Field></div>
          </div>
          {seqsOf(targetName(main)).includes(main.seq) && (
            <div className="mt-2 text-xs text-amber-700">Ya existe la R{main.seq} en este test. Elige otro número, o bórrala en Rondas para volver a cargarla.</div>
          )}
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {/* 1 · XML */}
          <div className="flex flex-col gap-2">
            <div className={`rounded-lg border-2 border-dashed p-4 text-center ${tests.length ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-300 bg-slate-50'}`}>
              <FileCode2 className="w-8 h-8 mx-auto text-blue-500" />
              <div className="text-sm font-bold mt-1">1 · Carpeta del reporte XML</div>
              <div className="text-xs text-slate-500">XML de Clash Detective y, si la tienes, la carpeta de imágenes del reporte.</div>
              <div className="flex justify-center gap-2 mt-3">
                <Button size="sm" onClick={() => dirRef.current?.click()}><FolderOpen className="w-3.5 h-3.5" /> Elegir carpeta</Button>
                <Button size="sm" variant="outline" onClick={() => xmlRef.current?.click()}><FileCode2 className="w-3.5 h-3.5" /> Archivos</Button>
              </div>
              <input ref={xmlRef} type="file" accept=".xml,image/*" multiple className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; handle(fl); }} />
              <input ref={dirRef} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; handle(fl); }} />
            </div>
            {scan.busy && <Progress pct={40} label={scan.info} />}
            {!scan.busy && scan.info && <div className="text-xs text-slate-600">{scan.info}</div>}
            {scan.warn && <div className="text-xs rounded-md bg-amber-50 border border-amber-200 text-amber-800 p-2">{scan.warn}</div>}
            {tests.length > 0 && (
              <div className="rounded-lg bg-blue-50 border border-blue-100 p-3 text-sm">
                <div className="font-semibold text-blue-900">{tests.length} test(s) · {total} interferencias · {withImg} con captura</div>
                {tests.length === 1 ? (
                  <div className="mt-1 text-xs text-blue-800">• {tests[0].name}: {tests[0].results.length} → se carga en el test elegido arriba.</div>
                ) : (
                  <div className="mt-2 flex flex-col gap-1.5">
                    <div className="text-xs text-blue-800">El XML trae varios tests: elige a qué test de la plataforma va cada uno.</div>
                    {tests.map((t, i) => {
                      const a = assign[i] ?? { target: NEW, newName: t.name, seq: 1 };
                      return (
                        <div key={t.name} className="rounded-md bg-white/80 border border-blue-100 p-1.5 text-xs">
                          <div className="font-semibold text-slate-700 truncate" title={t.name}>{t.name} · {t.results.length}</div>
                          <div className="mt-1 flex gap-1">
                            <select className="flex-1 min-w-0 rounded border border-slate-300 px-1 py-0.5" value={a.target} onChange={(e) => setA(i, { target: e.target.value, seqTouched: false })}>
                              {known.map((k) => <option key={k.name} value={k.name}>{k.name}</option>)}
                              <option value={NEW}>＋ Test nuevo</option>
                            </select>
                            {a.target === NEW && <input className="flex-1 min-w-0 rounded border border-slate-300 px-1 py-0.5" value={a.newName} onChange={(e) => setA(i, { newName: e.target.value.toUpperCase() })} />}
                            <span className="inline-flex items-center rounded border border-slate-300 bg-white px-1">
                              R<input type="number" min={1} className="w-10 px-0.5 py-0.5 focus:outline-none" value={a.seq} onChange={(e) => setA(i, { seq: Math.max(1, +e.target.value || 1), seqTouched: true })} />
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            {errors.map((e) => <div key={e} className="text-xs text-red-600">{e}</div>)}
          </div>

          {/* 2 · MODELOS */}
          <div className="flex flex-col gap-2">
            <div className={`rounded-lg border-2 border-dashed p-4 text-center ${modelFiles.length ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-300 bg-slate-50'}`}>
              <Box className="w-8 h-8 mx-auto text-violet-500" />
              <div className="text-sm font-bold mt-1">2 · Carpeta de los modelos</div>
              <div className="text-xs text-slate-500">IFC, GLB o FBX se podrán ver en el Clash Detective. NWC, NWD y RVT solo se archivan.</div>
              <a href={`${import.meta.env.BASE_URL}descargas/BIMLoading_NWC_a_GLB.zip`} download className="text-xs text-violet-700 font-semibold hover:underline" title="Convierte NWC a GLB ligeros (< 50 MB) alineados con el Clash Detective, sin abrir Navisworks">
                ¿Tienes NWC? Descarga el convertidor NWC a GLB
              </a>
              <div className="flex justify-center gap-2 mt-3">
                <Button size="sm" onClick={() => modelDirRef.current?.click()}><FolderOpen className="w-3.5 h-3.5" /> Elegir carpeta</Button>
                <Button size="sm" variant="outline" onClick={() => modelRef.current?.click()}><Box className="w-3.5 h-3.5" /> Archivos</Button>
              </div>
              <input ref={modelRef} type="file" multiple className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; addModels(fl); }} />
              <input ref={modelDirRef} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; addModels(fl); }} />
            </div>
            {modelFiles.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-white p-2 text-xs max-h-40 overflow-auto">
                {modelFiles.map((f) => (
                  <div key={f.name} className="flex items-center gap-2 py-0.5">
                    <span className={`px-1 rounded text-[10px] font-bold uppercase ${VIEWABLE_RE.test(f.name) ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{f.name.split('.').pop()}</span>
                    <span className="flex-1 truncate" title={f.name}>{f.name}</span>
                    <span className="text-slate-400 whitespace-nowrap">{(f.size / 1e6).toFixed(1)} MB</span>
                    <button className="text-slate-400 hover:text-red-600" onClick={() => setModelFiles((p) => p.filter((x) => x !== f))}>×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-3 text-xs">
          <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-2.5">
            <input type="checkbox" className="mt-0.5" checked={toCloud} onChange={(e) => setToCloud(e.target.checked)} />
            <span>
              <b>Subir a la nube los modelos de hasta 50 MB</b> (IFC/GLB/FBX), para verlos desde cualquier equipo.
              {modelFiles.some((f) => VIEWABLE_RE.test(f.name) && f.size > CLOUD_LIMIT) && (
                <span className="block text-amber-700 mt-0.5">Los de más de 50 MB se abrirán desde la carpeta de OneDrive.</span>
              )}
            </span>
          </label>
          {archive.handle ? (
            <label className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-2.5 text-sky-900">
              <input type="checkbox" className="mt-0.5" checked={toArchive} onChange={(e) => setToArchive(e.target.checked)} />
              <span><b>Guardar copia en OneDrive</b> ({archive.handle.name}\RONDAS): XML, imágenes, modelos y resumen.</span>
            </label>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 p-2.5 text-slate-500">
              Vincula la carpeta de OneDrive del proyecto (arriba, en Rondas) para archivar la ronda completa y abrir modelos grandes.
            </div>
          )}
        </div>
        <Field label="Notas"><textarea rows={2} className={inputCls} value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} placeholder="Versión de cada disciplina, observaciones…" /></Field>
      </div>
      {progress && <div className="mt-4"><Progress pct={progress.pct} label={progress.msg} /></div>}
      <div className="flex justify-end gap-2 mt-5">
        <Button variant="outline" onClick={onClose} disabled={!!progress}>Cancelar</Button>
        <Button
          disabled={tests.length === 0}
          loading={!!progress}
          onClick={async () => {
            // tests renombrados al test de la plataforma elegido, con su consecutivo
            const used = new Set<string>();
            const finalTests: ClashTest[] = [];
            for (let i = 0; i < tests.length; i++) {
              const a = assign[i] ?? main;
              const tn = targetName(a);
              if (!tn) return toast.err(`Escribe el nombre del test nuevo para «${tests[i].name}».`);
              if (used.has(tn.toLowerCase())) return toast.err(`Dos tests del XML van al mismo test «${tn}». Cada test recibe una sola ronda.`);
              used.add(tn.toLowerCase());
              if (seqsOf(tn).includes(a.seq)) return toast.err(`Ya existe la R${a.seq} en el test «${tn}».`);
              const t = tests[i];
              finalTests.push({ ...t, name: tn, summary: t.summary ? { ...t.summary, name: tn } : t.summary, results: t.results.map((r) => ({ ...r, testName: tn })), roundSeq: a.seq } as any);
            }
            const archiveOk = toArchive && archive.handle ? await ensurePermission(archive.handle, true) : false;
            if (toArchive && archive.handle && !archiveOk) toast.err('Sin permiso para la carpeta de OneDrive; la ronda se guardará solo en la nube.');
            try {
              const saved = await saveRound({
                projectId: project.id,
                number: meta.number,
                name: roundName,
                issuedAt: meta.issuedAt,
                notes: meta.notes,
                source: 'navisworks',
                tests: finalTests,
                imageMap,
                disciplines: project.disciplines,
                onProgress: (msg, pct) => setProgress({ msg, pct }),
              });
              await saveRoundXmlSources(project.id, saved.id, xmlFiles).catch(() => undefined);
              let where = '';
              if (archiveOk) {
                try {
                  const urlToFile = new Map(Object.values(imageMap).filter((e) => e.file).map((e) => [e.url, e.file!]));
                  const used = new Set<string>();
                  tests.forEach((t) => t.results.forEach((r) => r.hasCustomImage && r.imageUrl && urlToFile.has(r.imageUrl) && used.add(r.imageUrl)));
                  where = await writeRoundArchive(archive.handle, {
                    round: saved,
                    projectName: project.name,
                    xml: xmlFiles,
                    images: [...used].map((u) => ({ name: urlToFile.get(u)!.name, blob: urlToFile.get(u)! })),
                    models: modelFiles.map((f) => ({ name: f.name, blob: f })),
                    tests,
                    onProgress: (msg, pct) => setProgress({ msg, pct }),
                  });
                } catch (e: any) {
                  toast.err(`La ronda se guardó en la nube, pero falló la copia en OneDrive: ${e.message}`);
                }
              }
              if (modelFiles.length) {
                try {
                  const folder = roundFolderName(saved);
                  const list = await uploadRoundModels(
                    project.id,
                    saved.id,
                    modelFiles.map((f) => ({
                      name: f.name,
                      blob: f,
                      discipline: guessDiscipline({ path: [f.name], properties: [], id: '' } as any, project.disciplines),
                      archive_path: where ? `RONDAS/${folder}/MODELOS/${safeName(f.name)}` : null,
                    })),
                    toCloud,
                    (msg, pct) => setProgress({ msg, pct })
                  );
                  await setRoundModels(saved.id, list);
                } catch (e: any) {
                  toast.err(`La ronda se guardó, pero falló el registro de modelos: ${e.message}`);
                }
              }
              await reloadRounds();
              toast.ok(`${targetName(main)} · R${main.seq} guardada con ${total} interferencias.` + (where ? ` Copia en ${archive.handle.name}\\${where}` : ''));
              onClose();
            } catch (e) {
              setProgress(null);
              toast.err(e);
            }
          }}
        >
          Guardar ronda
        </Button>
      </div>
    </Modal>
  );
}


/** Agrega a una ronda existente los modelos e imágenes de una carpeta (sin volver a cargar el XML). */

// ---------------- Botón XML: cargar / reemplazar el reporte de una ronda ----------------
function RoundXmlModal({ round, onClose }: { round: Round; onClose: () => void }) {
  const { project, reloadRounds, toast } = useProject();
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);
  const [tests, setTests] = useState<ClashTest[]>([]);
  const [imageMap, setImageMap] = useState<ImageMap>({});
  const [info, setInfo] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);
  const xmlRef = useRef<File[]>([]);

  const read = async (fl: File[]) => {
    const xmls = fl.filter((f) => f.name.toLowerCase().endsWith('.xml'));
    xmlRef.current = xmls;
    const imgs = fl.filter((f) => /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name));
    const map = imgs.length ? buildImageMap(imgs) : {};
    const errs: string[] = [];
    const parsed: ClashTest[] = [];
    for (const f of xmls) {
      try {
        const r = parseNavisworksXML(await f.text());
        if (r.error) errs.push(`${f.name}: ${r.error}`);
        else if (!r.tests.length) errs.push(`${f.name}: el XML no contiene tests de Clash Detective.`);
        else parsed.push(...r.tests);
      } catch (e: any) {
        errs.push(`${f.name}: ${e?.message ?? e}`);
      }
    }
    if (!xmls.length) errs.push('No se encontró ningún archivo .xml. Exporta el reporte de Clash Detective con Formato = «XML».');
    setErrors(errs);
    setImageMap(map);
    setTests(applyImagesToTests(parsed, map));
    setInfo(`${xmls.length} XML · ${imgs.length} imagen(es)`);
  };

  const total = tests.reduce((s2, t) => s2 + t.results.length, 0);
  const withImg = tests.reduce((s2, t) => s2 + t.results.filter((r) => r.hasCustomImage).length, 0);

  const apply = async () => {
    try {
      await replaceRoundReport({ round, tests, imageMap, disciplines: project.disciplines, onProgress: (msg, pct) => setProgress({ msg, pct }) });
      await saveRoundXmlSources(project.id, round.id, xmlRef.current).catch(() => undefined);
      await reloadRounds();
      toast.ok(`R${round.number}: reporte XML actualizado (${total} interferencias).`);
      onClose();
    } catch (e) {
      setProgress(null);
      toast.err(e);
    }
  };

  return (
    <Modal title={`Sustituir XML · R${round.number} · ${round.name}`} onClose={progress ? () => undefined : onClose}>
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-slate-600">
          Elige el reporte <b>XML</b> de Clash Detective de esta ronda. Puedes elegir solo el archivo, o la <b>carpeta</b> del reporte para incluir también sus imágenes.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => fileRef.current?.click()}><FileCode2 className="w-4 h-4" /> Archivo XML</Button>
          <Button variant="outline" onClick={() => dirRef.current?.click()}><FolderOpen className="w-4 h-4" /> Carpeta (XML + imágenes)</Button>
        </div>
        <input ref={fileRef} type="file" accept=".xml" multiple className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; read(fl); }} />
        <input ref={dirRef} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; read(fl); }} />
        {info && (
          <div className="rounded-lg border bg-slate-50 p-3 text-xs flex flex-col gap-1">
            <div>Archivos leídos: {info}</div>
            {tests.length > 0 && <div><b>{tests.length}</b> test(s) · <b>{total}</b> interferencias · <b>{withImg}</b> con captura</div>}
            {errors.map((e) => <div key={e} className="text-red-600">{e}</div>)}
          </div>
        )}
        {tests.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
            Se reemplazará el reporte actual de R{round.number} ({round.stats.total} interferencias) por este XML. Los comentarios, asignaciones y el seguimiento se conservan;
            las capturas anteriores se mantienen en las interferencias que no traigan imagen nueva.
          </div>
        )}
        {progress && <Progress pct={progress.pct} label={progress.msg} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={!!progress}>Cancelar</Button>
          <Button onClick={apply} loading={!!progress} disabled={!tests.length}>Reemplazar reporte</Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Botón Modelos: elegir formato y cargar modelos a una ronda ----------------
const MODEL_FORMATS = [
  { id: 'ifc', label: 'IFC', accept: '.ifc', desc: 'Modelo BIM abierto (Revit → Exportar IFC). Conserva GUID y propiedades.' },
  { id: 'glb', label: 'GLB / GLTF', accept: '.glb,.gltf', desc: 'Modelo ligero para web. Rápido de abrir en el visor.' },
  { id: 'fbx', label: 'FBX', accept: '.fbx', desc: 'Exportado desde Navisworks o Revit. Conserva la jerarquía de elementos.' },
] as const;

// nombre base de un modelo sin extensión ni sufijo de versión (-A00, -V01, _R2…)
const modelBase = (n: string) =>
  n
    .replace(/\.[^.]+$/, '')
    .replace(/[-_ ]?(?:[AVR]\d{1,3}|rev\s*\d+)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

function RoundModelsModal({ round, onClose }: { round: Round; onClose: () => void }) {
  const { project, reloadRounds, toast } = useProject();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fmt, setFmt] = useState<(typeof MODEL_FORMATS)[number]['id'] | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  // archivo nuevo -> nombre del modelo actual que sustituye ('' = agregar como nuevo)
  const [replaces, setReplaces] = useState<Record<string, string>>({});
  // acciones directas sobre cada modelo cargado
  const [swap, setSwap] = useState<Record<string, File>>({}); // modelo actual -> archivo nuevo (cualquier formato)
  const [removeSet, setRemoveSet] = useState<Set<string>>(new Set());
  const swapRef = useRef<HTMLInputElement>(null);
  const [swapTarget, setSwapTarget] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);
  const current = MODEL_FORMATS.find((f) => f.id === fmt);
  const exts = current ? current.accept.split(',') : [];
  const prev: RoundModel[] = round.models ?? [];
  const discOf = (name: string) => guessDiscipline({ path: [name], properties: [], id: '' } as any, project.disciplines);

  const guessTarget = (f: File, taken: Set<string>) => {
    const free = prev.filter((m) => !taken.has(m.name) && !swap[m.name] && !removeSet.has(m.name));
    const same = free.find((m) => m.name === f.name);
    if (same) return same.name;
    const base = modelBase(f.name);
    const byBase = free.find((m) => modelBase(m.name) === base);
    if (byBase) return byBase.name;
    const d = discOf(f.name);
    const byDisc = d ? free.filter((m) => discOf(m.name) === d) : [];
    return byDisc.length === 1 ? byDisc[0].name : '';
  };

  const pick = (fl: File[]) => {
    const ok = fl.filter((f) => exts.some((x) => f.name.toLowerCase().endsWith(x)));
    if (ok.length < fl.length) toast.err(`Se ignoraron ${fl.length - ok.length} archivo(s) que no son ${current?.label}.`);
    const all = [...files.filter((x) => !ok.some((n) => n.name === x.name)), ...ok];
    const taken = new Set<string>();
    const r: Record<string, string> = {};
    all.forEach((f) => {
      const t = replaces[f.name] !== undefined && files.some((x) => x.name === f.name) ? replaces[f.name] : guessTarget(f, taken);
      r[f.name] = t;
      if (t) taken.add(t);
    });
    setFiles(all);
    setReplaces(r);
  };

  const swapFiles = Object.values(swap);
  const big = [...files, ...swapFiles].filter((f) => f.size > CLOUD_LIMIT);
  const replacedNames = new Set([...Object.values(replaces).filter(Boolean), ...Object.keys(swap), ...removeSet]);
  const pending = files.length + swapFiles.length + removeSet.size;

  const apply = async () => {
    try {
      const upFiles = [...swapFiles, ...files];
      const list = upFiles.length
        ? await uploadRoundModels(
            project.id,
            round.id,
            upFiles.map((f) => ({ name: f.name, blob: f, discipline: discOf(f.name) })),
            true,
            (msg, pct) => setProgress({ msg, pct: pct * 0.9 })
          )
        : [];
      const newNames = new Set(list.map((n) => n.name));
      const removed = prev.filter((m) => replacedNames.has(m.name) || newNames.has(m.name));
      // el modelo sustituido conserva su lugar en la lista
      const byName = new Map(list.map((n) => [n.name, n]));
      const placed = new Set<string>();
      const ordered: RoundModel[] = [];
      prev.forEach((m) => {
        const sw = swap[m.name];
        if (sw && byName.get(sw.name)) {
          ordered.push(byName.get(sw.name)!);
          placed.add(sw.name);
        } else if (!removed.includes(m)) ordered.push(m);
      });
      list.forEach((n) => !placed.has(n.name) && ordered.push(n));
      await setRoundModels(round.id, ordered);
      // borrar de la nube los archivos sustituidos (sin tocar los recién subidos)
      const newPaths = new Set(list.map((n) => n.storage_path).filter(Boolean));
      const toDelete = removed.map((m) => m.storage_path).filter((p): p is string => !!p && !newPaths.has(p));
      if (toDelete.length) {
        setProgress({ msg: 'Quitando los modelos sustituidos…', pct: 95 });
        await supabase.storage.from('models').remove(toDelete);
      }
      await reloadRounds();
      toast.ok(`R${round.number}: ${list.length} modelo(s) cargado(s)${removed.length ? `, ${removed.length} quitado(s) o sustituido(s)` : ''}.`);
      onClose();
    } catch (e) {
      setProgress(null);
      toast.err(e);
    }
  };

  return (
    <Modal title={`Modelos · R${round.number} · ${round.name}`} onClose={progress ? () => undefined : onClose} wide>
      <div className="flex flex-col gap-3 text-sm">
        <div className="rounded-lg border bg-slate-50 p-3 text-xs">
          <div className="font-bold text-slate-700 mb-1">Modelos cargados en esta ronda</div>
          {prev.length === 0 ? (
            <div className="text-slate-500">Ninguno todavía.</div>
          ) : (
            prev.map((m) => (
              <div key={m.name} className="py-1 border-b last:border-b-0 border-slate-200">
                <div className="flex items-center justify-between gap-2">
                  <div className={`min-w-0 flex-1 ${replacedNames.has(m.name) ? 'line-through text-red-500' : 'text-slate-700'}`}>
                    <div className="truncate font-semibold">{m.name}</div>
                    <div className="text-slate-500 no-underline">
                      {m.format.toUpperCase()} · {(m.size / 1e6).toFixed(1)} MB{!m.storage_path && ' · no está en la nube'}
                    </div>
                  </div>
                  {swap[m.name] || removeSet.has(m.name) ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const n = { ...swap };
                        delete n[m.name];
                        setSwap(n);
                        const r = new Set(removeSet);
                        r.delete(m.name);
                        setRemoveSet(r);
                      }}
                    >
                      Deshacer
                    </Button>
                  ) : (
                    <>
                      <Button size="sm" variant="outline" onClick={() => { setSwapTarget(m.name); swapRef.current?.click(); }}>
                        <Upload className="w-3.5 h-3.5" /> Sustituir
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setRemoveSet(new Set([...removeSet, m.name]))}>
                        <Trash2 className="w-3.5 h-3.5 text-red-600" /> Quitar
                      </Button>
                    </>
                  )}
                </div>
                {swap[m.name] && (
                  <div className="mt-1 text-emerald-700 font-semibold">
                    → se sustituye por {swap[m.name].name} ({swap[m.name].name.split('.').pop()!.toUpperCase()} · {(swap[m.name].size / 1e6).toFixed(1)} MB)
                  </div>
                )}
                {removeSet.has(m.name) && <div className="mt-1 text-red-600 font-semibold">→ se quitará de la ronda</div>}
              </div>
            ))
          )}
        </div>

        <input
          ref={swapRef}
          type="file"
          accept=".ifc,.glb,.gltf,.fbx"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f || !swapTarget) return;
            if (!VIEWABLE_RE.test(f.name)) return toast.err('Formato no válido: usa IFC, GLB, GLTF o FBX.');
            setSwap({ ...swap, [swapTarget]: f });
            setSwapTarget(null);
          }}
        />

        <div className="text-xs font-bold text-slate-600 uppercase tracking-wide">Agregar modelos nuevos · elige el formato</div>
        <div className="grid grid-cols-3 gap-2">
          {MODEL_FORMATS.map((f) => (
            <button
              key={f.id}
              onClick={() => { setFmt(f.id); setFiles([]); setReplaces({}); }}
              className={`rounded-lg border-2 p-3 text-left transition ${fmt === f.id ? 'border-violet-600 bg-violet-50' : 'border-slate-200 hover:border-violet-300'}`}
            >
              <div className="flex items-center gap-1.5 font-bold text-slate-800"><Box className="w-4 h-4 text-violet-600" /> {f.label}</div>
              <div className="text-[11px] text-slate-500 mt-1 leading-snug">{f.desc}</div>
            </button>
          ))}
        </div>

        {current && (
          <>
            <div className="text-xs font-bold text-slate-600 uppercase tracking-wide mt-1">Selecciona los archivos {current.label}</div>
            <Button variant="outline" onClick={() => inputRef.current?.click()}><Upload className="w-4 h-4" /> Seleccionar archivos {current.label}</Button>
            <input ref={inputRef} type="file" accept={current.accept} multiple className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; pick(fl); }} />
          </>
        )}

        {files.length > 0 && (
          <>
            <div className="text-xs font-bold text-slate-600 uppercase tracking-wide mt-1">Confirma si cada archivo nuevo sustituye a un modelo cargado</div>
            <div className="rounded-lg border divide-y text-xs">
              {files.map((f) => (
                <div key={f.name} className="p-2 flex flex-col md:flex-row md:items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold truncate">{f.name}</div>
                    <div className={f.size > CLOUD_LIMIT ? 'text-amber-700' : 'text-slate-500'}>{(f.size / 1e6).toFixed(1)} MB</div>
                  </div>
                  <span className="text-slate-500">sustituye a</span>
                  <select
                    className={inputCls + ' md:!w-80 !py-1 text-xs'}
                    value={replaces[f.name] ?? ''}
                    onChange={(e) => setReplaces({ ...replaces, [f.name]: e.target.value })}
                  >
                    <option value="">— Ninguno (agregar como nuevo) —</option>
                    {prev.map((m) => (
                      <option key={m.name} value={m.name} disabled={!!swap[m.name] || removeSet.has(m.name) || Object.entries(replaces).some(([k, v]) => v === m.name && k !== f.name)}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </>
        )}
        {replacedNames.size > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
            Los modelos tachados se quitarán de la ronda y su archivo se borrará de la nube.
          </div>
        )}
        {big.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
            {big.length} archivo(s) pasan de 50 MB: se registran en la ronda pero no se suben a la nube. Para verlos en el visor, reduce su tamaño (por ejemplo, exporta GLB con compresión Draco).
          </div>
        )}

        {progress && <Progress pct={progress.pct} label={progress.msg} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={!!progress}>Cancelar</Button>
          <Button onClick={apply} loading={!!progress} disabled={!pending}>
            Aplicar cambios{pending ? ` (${pending})` : ''}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Ventana flotante «Sincronizar» (plataforma → Navisworks) ----------------
type SyncRow = { id: string; round_id: string; test_name: string | null; direction: string; requested_name: string | null; created_at: string; applied_at: string | null; applied_name: string | null; result?: any };
const SYNC_FIELDS = ['Status', 'Assigned To', 'Priority', 'Description', 'Approved By', 'Date Approved', 'Resolved By', 'Date Resolved', 'Comments'];

function SyncModal({
  round,
  label,
  test,
  syncs,
  reload,
  onSend,
  onCancelReq,
  onClose,
}: {
  round: Round;
  label: string;
  test?: string;
  syncs: SyncRow[];
  reload: () => Promise<void>;
  onSend: () => Promise<void>;
  onCancelReq: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const pending = syncs.find((q) => q.direction === 'to_navisworks' && !q.applied_at && (q.test_name ?? '') === (test ?? ''));
  const [sentAt, setSentAt] = useState<number | null>(pending ? new Date(pending.created_at).getTime() : null);
  const [results, setResults] = useState<Record<string, any>>({});
  const lastDone = syncs.find((q) => q.applied_at);
  const justApplied = sentAt && lastDone && lastDone.direction === 'to_navisworks' && new Date(lastDone.applied_at!).getTime() >= sentAt - 2000 ? lastDone : null;
  const fmt = (d: string) => new Date(d).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

  // mientras espera a Navisworks, revisa cada 4 s
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void reload(), 4000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending?.id]);
  // resultado de las sincronizaciones aplicadas (cuántas encontró / cambió)
  useEffect(() => {
    const ids = syncs.filter((q) => q.applied_at && !(q.id in results)).map((q) => q.id);
    if (!ids.length) return;
    supabase
      .from('sync_requests')
      .select('id,result')
      .in('id', ids)
      .then(({ data }) => setResults((r) => ({ ...r, ...Object.fromEntries((data ?? []).map((x: any) => [x.id, x.result ?? {}])) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncs]);

  const step = justApplied ? 3 : pending ? 2 : 1;
  const Step = ({ n, title, sub }: { n: number; title: string; sub: React.ReactNode }) => (
    <div className="flex gap-3 items-start">
      <div
        className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-bold ${
          step > n || (n === 3 && step === 3) ? 'bg-emerald-500 text-white' : step === n ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-500'
        }`}
      >
        {step > n || (n === 3 && step === 3) ? '✓' : step === n && n === 2 ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : n}
      </div>
      <div className="text-sm">
        <div className="font-semibold text-slate-800">{title}</div>
        <div className="text-xs text-slate-500">{sub}</div>
      </div>
    </div>
  );
  const res = justApplied ? results[justApplied.id] : null;

  return (
    <Modal title={`Sincronizar · ${test ? `${test} · ${label}` : `Ronda ${label}`}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-center justify-center gap-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
          <span className="px-3 py-1 rounded-md bg-blue-600 text-white text-sm font-semibold">Plataforma</span>
          <RefreshCw className={`w-5 h-5 ${pending ? 'text-amber-500 animate-spin' : 'text-emerald-600'}`} style={pending ? { animationDuration: '2.5s' } : undefined} />
          <span className="px-3 py-1 rounded-md bg-slate-800 text-white text-sm font-semibold">Navisworks</span>
        </div>
        <div>
          <div className="text-xs font-semibold text-slate-500 mb-1.5">Se envía {test ? `el test «${test}»` : 'todos los tests de la ronda'}:</div>
          <div className="flex flex-wrap gap-1.5">
            {SYNC_FIELDS.map((f) => (
              <span key={f} className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                {f}
              </span>
            ))}
          </div>
        </div>
        <div className="space-y-3 border-t pt-3">
          <Step n={1} title="Enviar desde la plataforma" sub={pending ? `Enviada por ${pending.requested_name ?? 'el equipo'} · ${fmt(pending.created_at)}` : 'Presiona «Enviar a Navisworks».'} />
          <Step
            n={2}
            title="Navisworks la aplica en Clash Detective"
            sub={
              <>
                Con el proyecto vinculado, abre el <b>Panel en vivo</b> (se aplica sola) o pulsa <b>Sincronizar</b> en la pestaña BIM Loading.
              </>
            }
          />
          <Step
            n={3}
            title="Aplicada"
            sub={
              justApplied
                ? `${fmt(justApplied.applied_at!)}${justApplied.applied_name ? ` · ${justApplied.applied_name}` : ''}${res ? ` · ${res.found ?? 0} encontradas, ${res.changed ?? 0} con cambios, ${res.comments ?? 0} comentario(s)` : ''}. Guarda el NWF/NWD en Navisworks.`
                : 'Aquí verás el resultado en cuanto Navisworks termine.'
            }
          />
        </div>
        {syncs.filter((q) => q.applied_at).length > 0 && (
          <div className="border-t pt-3">
            <div className="text-xs font-semibold text-slate-500 mb-1">Historial</div>
            <ul className="text-xs text-slate-600 space-y-0.5 max-h-28 overflow-auto">
              {syncs
                .filter((q) => q.applied_at)
                .slice(0, 6)
                .map((q) => (
                  <li key={q.id}>
                    {fmt(q.applied_at!)} · {q.direction === 'to_navisworks' ? 'Plataforma → Navisworks' : 'Navisworks → Plataforma'}
                    {q.test_name ? ` · ${q.test_name}` : ''}
                    {q.applied_name ? ` · ${q.applied_name}` : ''}
                  </li>
                ))}
            </ul>
          </div>
        )}
        <div className="flex justify-between gap-2 border-t pt-3">
          {pending ? (
            <Button variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { await onCancelReq(pending.id); setSentAt(null); } finally { setBusy(false); } }}>
              Cancelar solicitud
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              {pending ? 'Cerrar (sigue pendiente)' : 'Cerrar'}
            </Button>
            {!pending && (
              <Button
                loading={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    setSentAt(Date.now());
                    await onSend();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <RefreshCw className="w-4 h-4" /> {justApplied ? 'Enviar otra vez' : 'Enviar a Navisworks'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Ventanas flotantes: cambiar nombre y eliminar ronda ----------------
function RenameRoundModal({
  round,
  label,
  test,
  onSave,
  onClose,
}: {
  round: Round;
  label: string;
  test?: string;
  onSave: (r: Round, label: string, name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(round.name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const clean = name.trim();
  const save = async () => {
    if (!clean) return setErr('Escribe un nombre para la ronda.');
    if (clean === round.name) return onClose();
    setBusy(true);
    setErr('');
    try {
      await onSave(round, label, clean);
      onClose();
    } catch (e: any) {
      setErr(e?.message ?? String(e));
      setBusy(false);
    }
  };
  return (
    <Modal title="Cambiar nombre de la ronda" onClose={busy ? () => undefined : onClose}>
      <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
        <span className="inline-flex h-8 min-w-[2.5rem] items-center justify-center rounded-md bg-slate-900 px-2 text-[13px] font-bold text-white">{label}</span>
        <div className="min-w-0 text-sm">
          <div className="truncate font-semibold text-slate-800">{test ?? 'Ronda de coordinación'}</div>
          <div className="text-xs text-slate-500">
            Emitida el {round.issued_at} · {round.stats.total.toLocaleString('es-MX')} interferencias
          </div>
        </div>
      </div>
      <label className="mt-4 block text-[13px] font-medium text-slate-700" htmlFor="round-name">
        Nombre de la ronda
      </label>
      <input
        id="round-name"
        autoFocus
        maxLength={200}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape' && !busy) onClose();
        }}
        className={`${inputCls} mt-1`}
        placeholder="Ej. Ronda 3 · entrega de instalaciones"
      />
      <div className="mt-1 flex justify-between text-[11px] text-slate-400">
        <span>Se actualiza en la plataforma y en Navisworks («Sincronizar» y «Publicar ronda»).</span>
        <span className="tabular-nums">{clean.length}/200</span>
      </div>
      {err && <div className="mt-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{err}</div>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={busy}>
          Cancelar
        </Button>
        <Button loading={busy} disabled={!clean} onClick={save}>
          <Pencil className="h-4 w-4" /> Guardar nombre
        </Button>
      </div>
    </Modal>
  );
}

function DeleteRoundModal({
  round,
  label,
  test,
  tests,
  onDelete,
  onClose,
}: {
  round: Round;
  label: string;
  test?: string;
  tests: { name: string; round_seq: number | null }[];
  onDelete: (r: Round, label: string) => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const others = tests.filter((t) => !test || t.name.trim().toLowerCase() !== test.trim().toLowerCase());
  const nModels = round.models?.length ?? 0;
  return (
    <Modal title="Eliminar ronda" onClose={busy ? () => undefined : onClose}>
      <div className="flex gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
          <Trash2 className="h-5 w-5" />
        </div>
        <div className="min-w-0 text-sm text-slate-700">
          <p>
            Vas a eliminar la ronda <b>{label}</b> «{round.name}»{test ? <> del test <b>{test}</b></> : null}.
          </p>
          <p className="mt-1 text-slate-500">Esta acción no se puede deshacer.</p>
        </div>
      </div>
      <ul className="mt-4 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-700">
        <li>
          <b className="tabular-nums">{round.stats.total.toLocaleString('es-MX')}</b> interferencias con sus capturas y comentarios de esta ronda
        </li>
        <li>
          <b className="tabular-nums">{nModels}</b> {nModels === 1 ? 'modelo cargado' : 'modelos cargados'} en la ronda (los que usen otras rondas se conservan)
        </li>
        <li>Emitida el {round.issued_at}</li>
      </ul>
      {others.length > 0 && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          Esta ronda también contiene {others.length === 1 ? 'el test' : 'los tests'}{' '}
          {others.map((t, i) => (
            <span key={t.name}>
              {i > 0 ? ', ' : ''}
              <b>{t.name}</b>
              {t.round_seq ? ` (R${t.round_seq})` : ''}
            </span>
          ))}
          , que también se eliminará{others.length === 1 ? '' : 'n'}.
        </div>
      )}
      {err && <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{err}</div>}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={busy} autoFocus>
          Cancelar
        </Button>
        <button
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 disabled:opacity-60"
          onClick={async () => {
            setBusy(true);
            setErr('');
            try {
              await onDelete(round, label);
              onClose();
            } catch (e: any) {
              setErr(e?.message ?? String(e));
              setBusy(false);
            }
          }}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Eliminar ronda {label}
        </button>
      </div>
    </Modal>
  );
}
