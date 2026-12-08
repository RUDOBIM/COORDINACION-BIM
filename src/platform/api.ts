import { supabase } from './supabase';
import type { ClashComment, ClashResult, ClashTest } from '../types';
import type { ClashLite, DbComment, Member, ModelRecord, Project, Round, RoundModel, RoundStats, Tracking } from './types';
import { clashMatchKey, guessDiscipline } from './clashKey';
import type { ImageMap } from '../utils/imageMatcher';

const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};

/** Lee todas las filas paginando de 1000 en 1000 (límite por defecto de la API). */
export async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await build(from, from + page - 1);
    fail(error);
    out.push(...(data ?? []));
    if (!data || data.length < page) break;
  }
  return out;
}

// ---------------- Proyectos y equipo ----------------
export async function listProjects(): Promise<Project[]> {
  const { data, error } = await supabase.from('projects').select('*').order('created_at', { ascending: false });
  fail(error);
  return data as Project[];
}

export async function createProject(p: Partial<Project>): Promise<Project> {
  const { data: u } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from('projects')
    .insert({ ...p, created_by: u.user?.id })
    .select()
    .single();
  fail(error);
  return data as Project;
}

/** Sube el logo de la empresa / cliente del proyecto y lo guarda en el proyecto. */
export async function uploadProjectLogo(projectId: string, file: File, oldPath?: string | null): Promise<string> {
  const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `${projectId}/logo/logo_${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from('clash-images').upload(path, file, { contentType: file.type || 'image/png' });
  fail(error);
  const { error: e2 } = await supabase.from('projects').update({ logo_path: path }).eq('id', projectId);
  fail(e2);
  if (oldPath) await supabase.storage.from('clash-images').remove([oldPath]);
  return path;
}

export async function projectLogoUrl(path?: string | null): Promise<string | null> {
  if (!path) return null;
  const { data } = await supabase.storage.from('clash-images').createSignedUrl(path, 60 * 60 * 12);
  return data?.signedUrl ?? null;
}

export async function updateProject(id: string, patch: Partial<Project>) {
  const { error } = await supabase.from('projects').update(patch).eq('id', id);
  fail(error);
}

/** Lista recursivamente los archivos de una carpeta del almacenamiento. */
async function listAllFiles(bucket: string, prefix: string): Promise<string[]> {
  const out: string[] = [];
  const { data } = await supabase.storage.from(bucket).list(prefix, { limit: 1000 });
  for (const it of data ?? []) {
    const path = `${prefix}/${it.name}`;
    if (it.id === null) out.push(...(await listAllFiles(bucket, path))); // carpeta
    else out.push(path);
  }
  return out;
}

/** Elimina el proyecto y sus archivos en la nube (modelos y capturas). Solo el administrador. */
export async function deleteProject(id: string) {
  const role = await myRole(id);
  if (role !== 'admin') throw new Error('Solo el administrador puede eliminar el proyecto.');
  // archivos primero (mientras aún se tienen permisos sobre el proyecto)
  for (const bucket of ['models', 'clash-images']) {
    try {
      const files = await listAllFiles(bucket, id);
      for (let i = 0; i < files.length; i += 100) await supabase.storage.from(bucket).remove(files.slice(i, i + 100));
    } catch {
      /* si algún archivo no se puede borrar, se continúa con el proyecto */
    }
  }
  const { error } = await supabase.from('projects').delete().eq('id', id);
  fail(error);
}

export async function myRole(projectId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('my_role', { pid: projectId });
  fail(error);
  return data as string | null;
}

export async function listMembers(projectId: string): Promise<Member[]> {
  const { data, error } = await supabase.from('project_members').select('*').eq('project_id', projectId).order('role');
  fail(error);
  return data as Member[];
}

export async function addMember(m: { project_id: string; email?: string | null; display_name?: string | null; role: string; discipline?: string | null }) {
  const email = m.email?.trim().toLowerCase() || null;
  const { error } = await supabase.from('project_members').insert({ ...m, email, display_name: m.display_name?.trim() || null });
  if (error?.code === '23505') throw new Error('Ese correo ya está en el equipo del proyecto.');
  fail(error);
}

export async function updateMember(id: string, patch: Partial<Member>) {
  const { error } = await supabase.from('project_members').update(patch).eq('id', id);
  fail(error);
}

/** Integrantes que ya se registraron e iniciaron sesión (estado «Activo»). */
export async function memberStatus(projectId: string): Promise<Set<string>> {
  const { data, error } = await supabase.rpc('member_status', { pid: projectId });
  fail(error);
  return new Set(((data ?? []) as { member_id: string; registered: boolean }[]).filter((r) => r.registered).map((r) => r.member_id));
}

/** Envía la invitación por correo (función invite-member). */
export async function inviteMember(projectId: string, email: string, fullName?: string | null): Promise<{ already?: boolean }> {
  const { data, error } = await supabase.functions.invoke('invite-member', {
    body: { project_id: projectId, email, full_name: fullName || undefined, redirect_to: window.location.origin + window.location.pathname },
  });
  if (error) {
    let msg = error.message;
    try {
      const j = await (error as any).context?.json?.();
      if (j?.error) msg = j.error;
    } catch {}
    throw new Error(msg);
  }
  if ((data as any)?.error) throw new Error((data as any).error);
  return data as { already?: boolean };
}

export async function removeMember(id: string) {
  const { error } = await supabase.from('project_members').delete().eq('id', id);
  fail(error);
}

// ---------------- Rondas ----------------
export function computeRoundStats(tests: ClashTest[]): RoundStats {
  const s: RoundStats = { total: 0, new: 0, active: 0, reviewed: 0, approved: 0, resolved: 0, tests: tests.length, byTest: {} };
  tests.forEach((t) => {
    s.byTest[t.name] = t.results.length;
    t.results.forEach((r) => {
      s.total++;
      s[r.status]++;
    });
  });
  return s;
}

export async function listRounds(projectId: string): Promise<Round[]> {
  const { data, error } = await supabase.from('rounds').select('*').eq('project_id', projectId).order('number');
  fail(error);
  return data as Round[];
}

export async function deleteRound(id: string) {
  const { data } = await supabase.from('rounds').select('models').eq('id', id).maybeSingle();
  let paths = ((data?.models as RoundModel[] | undefined) ?? []).map((m) => m.storage_path).filter(Boolean) as string[];
  if (paths.length) {
    // los GLB reutilizados por otras rondas (Navisworks «ronda anterior» / sin cambios) no se borran
    const { data: rd } = await supabase.from('rounds').select('id,project_id').eq('id', id).maybeSingle();
    if (rd) {
      const { data: others } = await supabase.from('rounds').select('models').eq('project_id', rd.project_id).neq('id', id);
      const used = new Set<string>();
      (others ?? []).forEach((o: any) => ((o.models as RoundModel[] | null) ?? []).forEach((m) => m.storage_path && used.add(m.storage_path)));
      paths = paths.filter((p) => !used.has(p));
    }
  }
  if (paths.length) await supabase.storage.from('models').remove(paths);
  const { error } = await supabase.from('rounds').delete().eq('id', id);
  fail(error);
}

export interface SaveRoundInput {
  projectId: string;
  number: number;
  name: string;
  issuedAt: string;
  notes?: string;
  source: 'navisworks' | 'web';
  tests: ClashTest[];
  imageMap?: ImageMap;
  disciplines: string[];
  onProgress?: (msg: string, pct: number) => void;
}

/** Guarda una ronda completa: tests, interferencias, imágenes y crea/actualiza el seguimiento. */
export async function saveRound(input: SaveRoundInput): Promise<Round> {
  const { projectId, tests, onProgress } = input;
  const p = (m: string, v: number) => onProgress?.(m, v);
  p('Creando ronda…', 2);
  const { data: round, error } = await supabase
    .from('rounds')
    .insert({
      project_id: projectId,
      number: input.number,
      name: input.name,
      issued_at: input.issuedAt,
      notes: input.notes || null,
      source: input.source,
      stats: computeRoundStats(tests),
    })
    .select()
    .single();
  fail(error);

  try {
    await writeRoundContent({ projectId, roundId: round.id, roundNumber: input.number, tests, imageMap: input.imageMap, disciplines: input.disciplines, p });
    p('Ronda guardada', 100);
    return round as Round;
  } catch (e) {
    await supabase.from('rounds').delete().eq('id', round.id);
    throw e;
  }
}


/** Escribe tests, interferencias, capturas y seguimiento de una ronda ya creada. */
async function writeRoundContent(o: {
  projectId: string;
  roundId: string;
  roundNumber: number;
  tests: ClashTest[];
  imageMap?: ImageMap;
  disciplines: string[];
  p: (m: string, v: number) => void;
  /** capturas previas por clash_key, para conservarlas al reemplazar el XML */
  keepImages?: Map<string, string>;
  /** consecutivo de la ronda dentro de cada test (nombre en minúsculas → número); si falta, el siguiente del test */
  seqs?: Map<string, number>;
}) {
  const { projectId, roundId, roundNumber, tests, imageMap, disciplines, p, keepImages, seqs } = o;
    // Imágenes: url (blob) -> File
    const urlToFile = new Map<string, File>();
    Object.values(imageMap ?? {}).forEach((e) => e.file && urlToFile.set(e.url, e.file));
    const uploaded = new Map<string, string>();
    const toUpload = new Set<string>();
    tests.forEach((t) => t.results.forEach((r) => r.hasCustomImage && r.imageUrl && urlToFile.has(r.imageUrl) && toUpload.add(r.imageUrl)));
    let n = 0;
    for (const url of toUpload) {
      const f = urlToFile.get(url)!;
      const safe = f.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `${projectId}/${roundId}/${n}_${safe}`;
      const { error: upErr } = await supabase.storage.from('clash-images').upload(path, f, { upsert: true, contentType: f.type || 'image/jpeg' });
      if (!upErr) uploaded.set(url, path);
      n++;
      if (n % 5 === 0) p(`Subiendo capturas ${n}/${toUpload.size}…`, 5 + (n / Math.max(1, toUpload.size)) * 35);
    }

    // Tests
    p('Guardando tests…', 42);
    const { data: testRows, error: tErr } = await supabase
      .from('clash_tests')
      .insert(
        tests.map((t, i) => ({
          round_id: roundId,
          project_id: projectId,
          name: t.name,
          test_type: t.testType,
          tolerance: t.tolerance ?? null,
          units: t.units,
          status: t.status ?? null,
          summary: t.summary,
          sort_order: i,
          round_seq: seqs?.get(t.name.trim().toLowerCase()) ?? (t as any).roundSeq ?? null,
        }))
      )
      .select('id,name');
    fail(tErr);
    const testId = new Map(testRows!.map((r: any) => [r.name, r.id]));

    // Interferencias
    const rows: any[] = [];
    const keys = new Map<string, string>();
    tests.forEach((t) =>
      t.results.forEach((r, i) => {
        const { imageUrl, rawXml, ...rest } = r;
        const key = clashMatchKey(r);
        keys.set(key, t.name);
        rows.push({
          round_id: roundId,
          project_id: projectId,
          test_id: testId.get(t.name),
          test_name: t.name,
          clash_key: key,
          seq: i,
          status: r.status,
          distance: r.distance,
          grid_location: r.gridLocation ?? null,
          discipline1: guessDiscipline(r.item1, disciplines),
          discipline2: guessDiscipline(r.item2, disciplines),
          data: { ...rest, imagePath: (imageUrl ? uploaded.get(imageUrl) : undefined) ?? keepImages?.get(key) ?? null },
        });
      })
    );
    const chunk = 400;
    for (let i = 0; i < rows.length; i += chunk) {
      const { error: cErr } = await supabase.from('clashes').insert(rows.slice(i, i + chunk));
      fail(cErr);
      p(`Guardando interferencias ${Math.min(i + chunk, rows.length)}/${rows.length}…`, 45 + ((i + chunk) / rows.length) * 45);
    }

    // Seguimiento: alta de nuevas llaves y actualización de last_round
    p('Actualizando seguimiento…', 92);
    const existing = await fetchAll<{ clash_key: string; tracking_status: string }>((a, b) =>
      supabase.from('clash_tracking').select('clash_key,tracking_status').eq('project_id', projectId).range(a, b)
    );
    const have = new Map(existing.map((e) => [e.clash_key, e.tracking_status]));
    const newOnes = [...keys.entries()]
      .filter(([k]) => !have.has(k))
      .map(([k, test]) => ({ project_id: projectId, clash_key: k, test_name: test, first_round: roundNumber, last_round: roundNumber }));
    for (let i = 0; i < newOnes.length; i += chunk) {
      const { error: e2 } = await supabase.from('clash_tracking').insert(newOnes.slice(i, i + chunk));
      fail(e2);
    }
    // Las que reaparecen marcadas como resueltas se reabren
    const reopened = [...keys.keys()].filter((k) => have.get(k) === 'resuelta' || have.get(k) === 'validada');
    const seen = [...keys.keys()].filter((k) => have.has(k));
    for (let i = 0; i < seen.length; i += 200) {
      await supabase.from('clash_tracking').update({ last_round: roundNumber }).eq('project_id', projectId).in('clash_key', seen.slice(i, i + 200));
    }
    for (let i = 0; i < reopened.length; i += 200) {
      await supabase.from('clash_tracking').update({ tracking_status: 'abierta' }).eq('project_id', projectId).in('clash_key', reopened.slice(i, i + 200));
    }
    await syncRoundTracking(roundId);
}

/** Guarda en la nube el/los XML originales de Navisworks de una ronda (para «Web to XML»). */
export async function saveRoundXmlSources(projectId: string, roundId: string, files: File[]) {
  if (!files.length) return;
  const prefix = `${projectId}/rondas/${roundId}/navisworks_xml`;
  const old = await listAllFiles('models', prefix);
  if (old.length) await supabase.storage.from('models').remove(old);
  for (const f of files) {
    const { error } = await supabase.storage
      .from('models')
      .upload(`${prefix}/${f.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`, f, { upsert: true, contentType: 'text/xml' });
    if (error) console.warn('XML original no guardado', error.message);
  }
}

/** Lee los XML originales guardados de una ronda (vacío si la ronda se cargó antes de guardarlos). */
export async function loadRoundXmlSources(projectId: string, roundId: string): Promise<{ name: string; text: string }[]> {
  const paths = await listAllFiles('models', `${projectId}/rondas/${roundId}/navisworks_xml`);
  const out: { name: string; text: string }[] = [];
  for (const p of paths) {
    const { data } = await supabase.storage.from('models').download(p);
    if (data) out.push({ name: p.split('/').pop()!, text: await data.text() });
  }
  return out;
}

/**
 * Recupera los grupos de Navisworks (<clashgroup>) desde los XML originales guardados de la ronda y los
 * guarda en cada interferencia. Para rondas cargadas antes de que la plataforma leyera los grupos.
 */
export async function recoverRoundGroups(projectId: string, roundId: string, onProgress?: (m: string) => void) {
  onProgress?.('Leyendo los XML guardados…');
  const files = await loadRoundXmlSources(projectId, roundId);
  if (!files.length) return { files: 0, groups: 0, updated: 0 };
  const map: Record<string, string> = {};
  const names = new Set<string>();
  const dec = (t: string) => t.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  for (const f of files) {
    const re = /<clashgroup\b([^>]*)>([\s\S]*?)<\/clashgroup>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(f.text))) {
      const nm = /\bname="([^"]*)"/i.exec(m[1])?.[1];
      if (!nm) continue;
      const g = dec(nm);
      names.add(g);
      const rr = /<clashresult\b[^>]*\bguid="([^"]+)"/gi;
      let k: RegExpExecArray | null;
      while ((k = rr.exec(m[2]))) map[k[1]] = g;
    }
  }
  const keys = Object.keys(map);
  let updated = 0;
  for (let i = 0; i < keys.length; i += 2000) {
    const part: Record<string, string> = {};
    keys.slice(i, i + 2000).forEach((k) => (part[k] = map[k]));
    onProgress?.(`Guardando grupos… ${Math.min(i + 2000, keys.length)} de ${keys.length}`);
    const { data, error } = await supabase.rpc('set_clash_groups', { p_round: roundId, p_map: part });
    fail(error);
    updated += (data as number) ?? 0;
  }
  return { files: files.length, groups: names.size, updated };
}

/** Deja Asignaciones y Clash Detective con la misma información (estatus, responsable, fecha). */
export async function syncRoundTracking(roundId: string) {
  const { error } = await supabase.rpc('sync_round_tracking', { rid: roundId });
  if (error) console.warn('sync_round_tracking', error.message);
}

/** Reemplaza el reporte XML de una ronda existente (tests + interferencias). Conserva las capturas previas
 *  de las interferencias que siguen existiendo y no traen imagen nueva. */
export async function replaceRoundReport(o: {
  round: Round;
  tests: ClashTest[];
  imageMap?: ImageMap;
  disciplines: string[];
  onProgress?: (msg: string, pct: number) => void;
}): Promise<void> {
  const p = (m: string, v: number) => o.onProgress?.(m, v);
  const { round } = o;
  p('Leyendo la ronda actual…', 1);
  const old = await fetchAll<{ clash_key: string; data: any }>((a, b) =>
    supabase.from('clashes').select('clash_key,data').eq('round_id', round.id).range(a, b)
  );
  const keepImages = new Map<string, string>();
  old.forEach((c) => c.data?.imagePath && keepImages.set(c.clash_key, c.data.imagePath));
  const { data: oldTests } = await supabase.from('clash_tests').select('name,round_seq').eq('round_id', round.id);
  const seqs = new Map<string, number>((oldTests ?? []).filter((t: any) => t.round_seq).map((t: any) => [String(t.name).trim().toLowerCase(), t.round_seq]));
  p('Quitando el reporte anterior…', 3);
  const { error: e1 } = await supabase.from('clashes').delete().eq('round_id', round.id);
  fail(e1);
  const { error: e2 } = await supabase.from('clash_tests').delete().eq('round_id', round.id);
  fail(e2);
  await writeRoundContent({
    projectId: round.project_id,
    roundId: round.id,
    roundNumber: round.number,
    tests: o.tests,
    imageMap: o.imageMap,
    disciplines: o.disciplines,
    p,
    keepImages,
    seqs,
  });
  const { error: e3 } = await supabase.from('rounds').update({ stats: computeRoundStats(o.tests) }).eq('id', round.id);
  await syncRoundTracking(round.id);
  fail(e3);
  p('Reporte actualizado', 100);
}

/** Reconstruye los ClashTest de una ronda para el espacio Detective. */
/** Ejecuta tareas asíncronas con un máximo de `n` a la vez. */
async function pool<T>(tasks: (() => Promise<T>)[], n: number): Promise<T[]> {
  const out: T[] = new Array(tasks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, tasks.length) }, async () => {
      while (next < tasks.length) {
        const i = next++;
        out[i] = await tasks[i]();
      }
    })
  );
  return out;
}

/**
 * Todas las interferencias de una ronda con las columnas pedidas, rápido aunque sean decenas de miles:
 * por prueba (clash test) y por tramos de «seq» (índice test_id+seq), 6 consultas a la vez, sin OFFSET.
 * El resultado sale en el orden de las pruebas y, dentro de cada una, por «seq».
 */
export async function fetchRoundClashes<T = any>(roundId: string, select: string, onProgress?: (got: number, total: number) => void, testRows?: any[]): Promise<T[]> {
  if (!testRows) {
    const { data, error } = await supabase.from('clash_tests').select('id,name,summary,sort_order').eq('round_id', roundId).order('sort_order');
    fail(error);
    testRows = data ?? [];
  }
  const total = testRows.reduce((n: number, t: any) => n + (Number(t.summary?.total) || 0), 0);
  const page = 1000;
  let got = 0;
  onProgress?.(0, total);
  const fetchRange = async (testId: string, from: number) => {
    for (let attempt = 0; ; attempt++) {
      const { data, error } = await supabase.from('clashes').select(select).eq('test_id', testId).gte('seq', from).lt('seq', from + page).order('seq');
      if (error && attempt < 4) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        continue;
      }
      fail(error);
      got += data?.length ?? 0;
      onProgress?.(got, Math.max(total, got));
      return (data ?? []) as any[];
    }
  };
  const jobs: (() => Promise<any[]>)[] = [];
  for (const t of testRows) {
    const n = Number(t.summary?.total) || 0;
    const ranges = Math.max(1, Math.ceil(n / page));
    for (let k = 0; k < ranges; k++) {
      const last = k === ranges - 1;
      jobs.push(async () => {
        const out = await fetchRange(t.id, k * page);
        if (last)
          for (let from = (k + 1) * page, more = out.length > 0; more; from += page) {
            const extra = await fetchRange(t.id, from);
            out.push(...extra);
            more = extra.length > 0;
          }
        return out;
      });
    }
  }
  return (await pool(jobs, 6)).flat() as T[];
}

export async function loadRoundTests(round: Round, onProgress?: (msg: string) => void): Promise<ClashTest[]> {
  const { data: testRows, error } = await supabase.from('clash_tests').select('*').eq('round_id', round.id).order('sort_order');
  fail(error);
  // interferencias: por prueba (clash test) y por tramos de «seq» (índice test_id+seq), varios a la vez.
  // Sin OFFSET ni conteo global: con rondas de decenas de miles de clashes eran lentos y daban error 500.
  const total = (testRows ?? []).reduce((n: number, t: any) => n + (Number(t.summary?.total) || 0), 0);
  const fmt = (n: number) => n.toLocaleString('es-MX');
  const page = 1000;
  let got = 0;
  onProgress?.(`Descargando interferencias… 0 de ${fmt(total)}`);
  const fetchRange = async (testId: string, from: number) => {
    for (let attempt = 0; ; attempt++) {
      const { data, error } = await supabase
        .from('clashes')
        .select('test_name,clash_key,seq,data')
        .eq('test_id', testId)
        .gte('seq', from)
        .lt('seq', from + page)
        .order('seq');
      if (error && attempt < 4) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        continue;
      }
      fail(error);
      got += data?.length ?? 0;
      onProgress?.(`Descargando interferencias… ${fmt(got)} de ${fmt(Math.max(total, got))}`);
      return (data ?? []) as any[];
    }
  };
  const jobs: (() => Promise<any[]>)[] = [];
  for (const t of testRows ?? []) {
    const n = Number(t.summary?.total) || 0;
    const ranges = Math.max(1, Math.ceil(n / page));
    for (let k = 0; k < ranges; k++) {
      const last = k === ranges - 1;
      jobs.push(async () => {
        const out = await fetchRange(t.id, k * page);
        // si el resumen se quedó corto, sigue leyendo tramos hasta que no haya más
        if (last) for (let from = (k + 1) * page, more = out.length > 0; more; from += page) {
          const extra = await fetchRange(t.id, from);
          out.push(...extra);
          more = extra.length > 0;
        }
        return out;
      });
    }
  }
  const pages = await pool(jobs, 6);
  const clashes = pages.flat();
  // capturas firmadas (lotes grandes en paralelo)
  const paths = clashes.map((c) => c.data?.imagePath).filter(Boolean) as string[];
  const signed = new Map<string, string>();
  let done = 0;
  if (paths.length) onProgress?.(`Preparando imágenes… 0 de ${paths.length.toLocaleString('es-MX')}`);
  await pool(
    Array.from({ length: Math.ceil(paths.length / 500) }, (_, i) => async () => {
      const chunk = paths.slice(i * 500, i * 500 + 500);
      const { data } = await supabase.storage.from('clash-images').createSignedUrls(chunk, 60 * 60 * 8);
      data?.forEach((d) => d.signedUrl && d.path && signed.set(d.path, d.signedUrl));
      done += chunk.length;
      onProgress?.(`Preparando imágenes… ${done.toLocaleString('es-MX')} de ${paths.length.toLocaleString('es-MX')}`);
    }),
    6
  );
  onProgress?.('Organizando la ronda…');
  // comentarios de plataforma
  const comments = await fetchAll<DbComment>((a, b) =>
    supabase.from('clash_comments').select('*').eq('project_id', round.project_id).order('created_at').range(a, b)
  );
  const byKey = new Map<string, DbComment[]>();
  comments.forEach((c) => {
    const l = byKey.get(c.clash_key);
    if (l) l.push(c);
    else byKey.set(c.clash_key, [c]);
  });
  const byTest = new Map<string, any[]>();
  clashes.forEach((c) => {
    const l = byTest.get(c.test_name);
    if (l) l.push(c);
    else byTest.set(c.test_name, [c]);
  });

  return (testRows ?? []).map((t: any) => ({
    name: t.name,
    units: t.units ?? 'm',
    testType: t.test_type ?? 'Hard',
    status: t.status ?? undefined,
    tolerance: t.tolerance ?? undefined,
    summary: t.summary,
    results: (byTest.get(t.name) ?? [])
      .map((c) => {
        const d = c.data as ClashResult & { imagePath?: string };
        const extra: ClashComment[] = (byKey.get(c.clash_key) ?? []).map((m) => ({
          id: `db-${m.id}`,
          author: m.author_name ?? 'Usuario',
          date: new Date(m.created_at).toLocaleString('es-MX'),
          body: (m.round_number ? `[R${m.round_number}] ` : '') + m.body,
          statusChange: undefined,
        }));
        return {
          ...d,
          imageUrl: d.imagePath ? signed.get(d.imagePath) : undefined,
          hasCustomImage: !!(d.imagePath && signed.get(d.imagePath)),
          comments: [...(d.comments ?? []), ...extra],
        } as ClashResult;
      }),
  }));
}

export async function loadProjectClashes(projectId: string): Promise<ClashLite[]> {
  // páginas por «id» (índice project_id+id): rápido aunque el proyecto tenga decenas de miles de clashes
  const out: ClashLite[] = [];
  let last = '';
  for (;;) {
    let q = supabase
      .from('clashes')
      .select('id,round_id,clash_key,status,test_name,discipline1,discipline2,grid_location,distance')
      .eq('project_id', projectId)
      .order('id')
      .limit(1000);
    if (last) q = q.gt('id', last);
    const { data, error } = await q;
    fail(error);
    const rows = (data ?? []) as any[];
    rows.forEach((r) => {
      last = r.id;
      delete r.id;
      out.push(r as ClashLite);
    });
    if (rows.length < 1000) break;
  }
  return out;
}

export async function loadClashDetail(roundId: string, key: string): Promise<ClashResult | null> {
  const { data } = await supabase.from('clashes').select('data').eq('round_id', roundId).eq('clash_key', key).limit(1).maybeSingle();
  return (data?.data as ClashResult) ?? null;
}

// ---------------- Seguimiento ----------------
export async function listTracking(projectId: string): Promise<Tracking[]> {
  return fetchAll<Tracking>((a, b) => supabase.from('clash_tracking').select('*').eq('project_id', projectId).range(a, b));
}

export async function updateTracking(projectId: string, keys: string[], patch: Partial<Tracking>) {
  for (let i = 0; i < keys.length; i += 200) {
    const { error } = await supabase
      .from('clash_tracking')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('project_id', projectId)
      .in('clash_key', keys.slice(i, i + 200));
    fail(error);
  }
}

// ---------------- Comentarios ----------------
export async function listComments(projectId: string, key?: string): Promise<DbComment[]> {
  let q = supabase.from('clash_comments').select('*').eq('project_id', projectId).order('created_at');
  if (key) q = q.eq('clash_key', key);
  const { data, error } = await q;
  fail(error);
  return data as DbComment[];
}

export async function addComment(projectId: string, key: string, body: string, authorName: string, roundNumber?: number, statusChange?: string) {
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('clash_comments').insert({
    project_id: projectId,
    clash_key: key,
    body,
    author_id: u.user?.id,
    author_name: authorName,
    round_number: roundNumber ?? null,
    status_change: statusChange ?? null,
  });
  fail(error);
}

// ---------------- Modelos ----------------
export async function listModels(projectId: string): Promise<ModelRecord[]> {
  const { data, error } = await supabase.from('models').select('*').eq('project_id', projectId).order('created_at', { ascending: false });
  fail(error);
  return data as ModelRecord[];
}

export async function addModelFromFile(projectId: string, file: File, discipline: string, version: string, onProgress?: (m: string) => void) {
  const ext = file.name.split('.').pop()!.toLowerCase();
  if (['nwc', 'nwd', 'nwf'].includes(ext)) throw new Error('Los NWC/NWD no se pueden visualizar en el navegador. Expórtalo desde Navisworks a FBX (Output → Export Scene → FBX) y sube el .fbx.');
  const format = ext === 'ifc' ? 'ifc' : ext === 'gltf' ? 'gltf' : ext === 'fbx' ? 'fbx' : 'glb';
  const path = `${projectId}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  onProgress?.('Subiendo archivo…');
  const { error: upErr } = await supabase.storage.from('models').upload(path, file, { upsert: false, contentType: 'application/octet-stream' });
  fail(upErr);
  const { error } = await supabase.from('models').insert({
    project_id: projectId,
    name: file.name.replace(/\.[^.]+$/, ''),
    discipline: discipline || null,
    format,
    storage_path: path,
    size_bytes: file.size,
    version_label: version || null,
  });
  fail(error);
}

export async function addModelFromUrl(projectId: string, name: string, url: string, discipline: string, version: string) {
  const lower = url.toLowerCase().split('?')[0];
  if (/\.(nwc|nwd|nwf)$/.test(lower)) throw new Error('Los NWC/NWD no se pueden visualizar en el navegador. Expórtalo a FBX desde Navisworks y registra el enlace al .fbx.');
  const format = lower.endsWith('.ifc') ? 'ifc' : lower.endsWith('.gltf') ? 'gltf' : lower.endsWith('.fbx') ? 'fbx' : 'glb';
  const { error } = await supabase.from('models').insert({
    project_id: projectId,
    name,
    discipline: discipline || null,
    format,
    external_url: url.trim(),
    version_label: version || null,
  });
  fail(error);
}

export async function deleteModel(m: ModelRecord) {
  if (m.storage_path) await supabase.storage.from('models').remove([m.storage_path]);
  const { error } = await supabase.from('models').delete().eq('id', m.id);
  fail(error);
}

export async function modelUrl(m: ModelRecord): Promise<string> {
  if (m.external_url) return m.external_url;
  const { data, error } = await supabase.storage.from('models').createSignedUrl(m.storage_path!, 60 * 60 * 4);
  fail(error);
  return data!.signedUrl;
}

// ---------------- Modelos de una ronda ----------------
export const VIEWABLE_RE = /\.(ifc|glb|gltf|fbx)$/i;
export const MODEL_FILE_RE = /\.(ifc|glb|gltf|fbx|nwc|nwd|nwf|rvt|dwg|skp)$/i;
export const CLOUD_LIMIT = 50 * 1024 * 1024;

/** Sube a la nube los modelos visibles de ≤ 50 MB y devuelve la lista para guardar en la ronda. */
export async function uploadRoundModels(
  projectId: string,
  roundId: string,
  files: { name: string; blob: Blob; discipline?: string | null; archive_path?: string | null }[],
  upload: boolean,
  onProgress?: (msg: string, pct: number) => void
): Promise<RoundModel[]> {
  const out: RoundModel[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const ext = f.name.split('.').pop()!.toLowerCase();
    let storage_path: string | null = null;
    if (upload && VIEWABLE_RE.test(f.name) && f.blob.size <= CLOUD_LIMIT) {
      onProgress?.(`Subiendo modelo ${f.name} a la nube…`, (i / files.length) * 100);
      const path = `${projectId}/rondas/${roundId}/${f.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const { error } = await supabase.storage.from('models').upload(path, f.blob, { upsert: true, contentType: 'application/octet-stream' });
      if (!error) storage_path = path;
    }
    out.push({ name: f.name, format: ext, size: f.blob.size, discipline: f.discipline ?? null, storage_path, archive_path: f.archive_path ?? null });
  }
  return out;
}

export async function setRoundModels(roundId: string, models: RoundModel[]) {
  const { error } = await supabase.from('rounds').update({ models }).eq('id', roundId);
  fail(error);
}

// ---------------- Edición de interferencias desde la tabla del Detective ----------------
/** Actualiza campos de una interferencia guardada (Approved By, Assigned To, Approved Date, comentarios del XML). */
export async function updateClashData(roundId: string, clashKey: string, clashId: string, patch: Record<string, unknown>) {
  const { data: rows, error } = await supabase.from('clashes').select('id,data').eq('round_id', roundId).eq('clash_key', clashKey);
  fail(error);
  const row = (rows ?? []).find((r: any) => r.data?.id === clashId) ?? rows?.[0];
  if (!row) throw new Error('No se encontró la interferencia en la ronda.');
  const upd: Record<string, unknown> = { data: { ...(row as any).data, ...patch } };
  if (patch.status) upd.status = patch.status; // columna usada por seguimiento y estadísticas
  const { error: e2 } = await supabase.from('clashes').update(upd).eq('id', (row as any).id);
  fail(e2);
}

/** Recalcula los conteos por estatus de una ronda (tras cambiar estatus desde el Detective). */
export async function refreshRoundStatusStats(round: Round) {
  const rows = await fetchAll<{ status: string }>((a, b) => supabase.from('clashes').select('status').eq('round_id', round.id).range(a, b));
  const st = { ...round.stats, total: rows.length, new: 0, active: 0, reviewed: 0, approved: 0, resolved: 0 } as any;
  rows.forEach((r) => r.status in st && st[r.status]++);
  const { error } = await supabase.from('rounds').update({ stats: st }).eq('id', round.id);
  fail(error);
}

/** Edita el texto de un comentario de la plataforma. */
export async function updateComment(id: string, body: string) {
  const { error } = await supabase.from('clash_comments').update({ body }).eq('id', id);
  fail(error);
}
