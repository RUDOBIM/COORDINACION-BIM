// BIM Loading · Enlace Navisworks ↔ Plataforma de coordinación.
// Lo usa el complemento de Navisworks (pestaña «BIM Loading»). Todas las operaciones corren con la sesión
// del usuario (RLS): solo ve y cambia los proyectos donde es integrante, con los permisos de su rol.
//
// Acciones (POST JSON { action, ... }):
//   projects       → proyectos del usuario y su rol
//   publish_*      → crea una ronda con los clashes leídos de Clash Detective (+ capturas y GLB ya subidos)
//   pull           → estado de la ronda (estatus, asignado, aprobado, comentarios, seguimiento) para Clash Detective
//   changes        → seguimiento y comentarios cambiados desde una fecha (panel en vivo)
//   comment        → agrega un comentario a una interferencia
//   set_tracking   → cambia el estado de seguimiento / responsable de interferencias
//   push_status    → sube a la plataforma los estatus / asignaciones editados en Navisworks
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { clashMatchKey, computeRoundStats, guessDiscipline, normStatus, testSummary, type ClashTest } from './core.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

class HttpError extends Error {
  constructor(public status: number, msg: string) {
    super(msg);
  }
}
const fail = (e: { message: string } | null) => {
  if (e) throw new HttpError(400, e.message);
};

async function fetchAll<T>(build: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    fail(error);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function role(db: SupabaseClient, pid: string): Promise<string | null> {
  const { data, error } = await db.rpc('my_role', { pid });
  fail(error);
  return (data as string) ?? null;
}
async function needRole(db: SupabaseClient, pid: string, coordinate: boolean) {
  const r = await role(db, pid);
  if (!r) throw new HttpError(403, 'No eres integrante de este proyecto.');
  if (coordinate && r !== 'admin' && r !== 'operativo') throw new HttpError(403, 'Tu rol en el proyecto es solo de consulta (Visualizador).');
  return r;
}

async function userName(db: SupabaseClient, jwt: string): Promise<{ id: string; name: string; email: string }> {
  const { data } = await db.auth.getUser(jwt);
  const u = data.user;
  if (!u) throw new HttpError(401, 'Sesión no válida. Vuelve a iniciar sesión.');
  const { data: p } = await db.from('profiles').select('full_name,email').eq('id', u.id).maybeSingle();
  const email = (p?.email as string) || u.email || '';
  const name = (p?.full_name as string) || (u.user_metadata?.full_name as string) || email.split('@')[0];
  return { id: u.id, name, email };
}

async function latestRound(db: SupabaseClient, pid: string, roundId?: string) {
  let q = db.from('rounds').select('id,number,name,issued_at,source,stats,created_at').eq('project_id', pid);
  q = roundId ? q.eq('id', roundId) : q.order('number', { ascending: false }).limit(1);
  const { data, error } = await q.maybeSingle();
  fail(error);
  return data as { id: string; number: number; name: string } | null;
}

// ------------------------------------------------------------------ acciones
async function projects(db: SupabaseClient, jwt: string) {
  const { data, error } = await db.from('projects').select('id,name,code,client,disciplines').order('created_at', { ascending: false });
  fail(error);
  const out = [];
  for (const p of data ?? []) {
    const r = await role(db, p.id).catch(() => null);
    const { data: last } = await db.from('rounds').select('number').eq('project_id', p.id).order('number', { ascending: false }).limit(1).maybeSingle();
    out.push({ ...p, role: r, last_round: last?.number ?? 0 });
  }
  return { projects: out, user: await userName(db, jwt) };
}

// La publicación va en partes (rondas con miles de interferencias):
//   publish_begin  → crea la ronda y sus tests
//   publish_append → agrega un bloque de interferencias (≈ 1 000 por llamada)
//   publish_commit → calcula estadísticas, seguimiento (nuevas / persistentes / reabiertas) y sincroniza
//   publish_abort  → borra la ronda si algo falló a medias
// Con into_round_id se ACTUALIZA una ronda existente: los tests publicados se cargan aparte (prefijo REPL) y
// en publish_commit sustituyen a los tests del mismo nombre de esa ronda; los demás tests de la ronda no cambian.
const REPL = '~reemplazo~';
async function publishBegin(db: SupabaseClient, b: any) {
  const pid = String(b.project_id || '');
  await needRole(db, pid, true);
  const tests: any[] = b.tests ?? [];
  if (!tests.length) throw new HttpError(400, 'No hay tests de Clash Detective para publicar.');
  if (b.into_round_id) {
    const round = await roundOf(db, pid, String(b.into_round_id));
    // restos de un intento anterior que se cortó
    await dropReplacements(db, round.id);
    const { data: mx } = await db.from('clash_tests').select('sort_order').eq('round_id', round.id).order('sort_order', { ascending: false }).limit(1).maybeSingle();
    const base = ((mx?.sort_order as number) ?? 0) + 1;
    const { error: tErr } = await db.from('clash_tests').insert(
      tests.map((t, i) => ({
        round_id: round.id,
        project_id: pid,
        name: REPL + String(t.name),
        test_type: t.testType || 'Hard',
        tolerance: typeof t.tolerance === 'number' ? t.tolerance : null,
        units: t.units || 'm',
        status: t.status ?? null,
        summary: {},
        sort_order: base + i,
      }))
    );
    fail(tErr);
    return { ok: true, round, replace: true };
  }
  const { data: last } = await db.from('rounds').select('number').eq('project_id', pid).order('number', { ascending: false }).limit(1).maybeSingle();
  const number = Number(b.number) > 0 ? Number(b.number) : (last?.number ?? 0) + 1;
  const { data: round, error } = await db
    .from('rounds')
    .insert({
      project_id: pid,
      number,
      name: String(b.name || `Ronda ${number}`),
      issued_at: b.issued_at || new Date().toISOString().slice(0, 10),
      notes: b.notes || null,
      source: 'navisworks',
      stats: { total: 0, new: 0, active: 0, reviewed: 0, approved: 0, resolved: 0, tests: tests.length, byTest: {} },
      models: Array.isArray(b.models) ? b.models : [],
    })
    .select('id,number,name')
    .single();
  fail(error);
  if (!round) throw new HttpError(500, 'No se pudo crear la ronda.');
  try {
    const { error: tErr } = await db.from('clash_tests').insert(
      tests.map((t, i) => ({
        round_id: round.id,
        project_id: pid,
        name: String(t.name),
        test_type: t.testType || 'Hard',
        tolerance: typeof t.tolerance === 'number' ? t.tolerance : null,
        units: t.units || 'm',
        status: t.status ?? null,
        summary: {},
        sort_order: i,
        round_seq: Number(t.seq) > 0 ? Number(t.seq) : null, // consecutivo de la ronda dentro del test (null = siguiente)
      }))
    );
    fail(tErr);
  } catch (e) {
    await db.from('rounds').delete().eq('id', round.id);
    throw e;
  }
  return { ok: true, round };
}

async function dropReplacements(db: SupabaseClient, roundId: string) {
  const { data: tmp } = await db.from('clash_tests').select('id').eq('round_id', roundId).like('name', REPL + '%');
  const ids = (tmp ?? []).map((t: any) => t.id);
  if (!ids.length) return;
  await db.from('clashes').delete().in('test_id', ids);
  await db.from('clash_tests').delete().in('id', ids);
}

async function roundOf(db: SupabaseClient, pid: string, rid: string) {
  const { data, error } = await db.from('rounds').select('id,number,name,project_id').eq('id', rid).eq('project_id', pid).maybeSingle();
  fail(error);
  if (!data) throw new HttpError(404, 'La ronda no existe (¿se borró?).');
  return data as { id: string; number: number; name: string };
}

async function publishAppend(db: SupabaseClient, b: any) {
  const pid = String(b.project_id || '');
  await needRole(db, pid, true);
  const round = await roundOf(db, pid, String(b.round_id || ''));
  const { data: proj } = await db.from('projects').select('disciplines').eq('id', pid).maybeSingle();
  const disciplines: string[] = (proj?.disciplines as string[]) ?? [];
  const { data: testRows, error: tErr } = await db.from('clash_tests').select('id,name').eq('round_id', round.id);
  fail(tErr);
  const testId = new Map((testRows ?? []).map((r: any) => [r.name, r.id]));
  const pre = b.replace ? REPL : '';
  const rows = (b.results ?? []).map((raw: any) => {
    const r = { ...raw, testName: String(raw.testName), status: normStatus(raw.status), comments: raw.comments ?? [] };
    if (!testId.has(pre + r.testName)) throw new HttpError(400, `Test desconocido: ${r.testName}`);
    return {
      round_id: round.id,
      project_id: pid,
      test_id: testId.get(pre + r.testName),
      test_name: r.testName,
      clash_key: clashMatchKey(r),
      seq: Number(raw.seq) || 0,
      status: r.status,
      distance: typeof r.distance === 'number' ? r.distance : null,
      grid_location: r.gridLocation ?? null,
      discipline1: guessDiscipline(r.item1, disciplines),
      discipline2: guessDiscipline(r.item2, disciplines),
      data: { ...r, imagePath: r.imagePath ?? null },
    };
  });
  for (let i = 0; i < rows.length; i += 400) {
    const { error } = await db.from('clashes').insert(rows.slice(i, i + 400));
    fail(error);
  }
  return { ok: true, inserted: rows.length };
}

async function publishCommit(db: SupabaseClient, b: any) {
  const pid = String(b.project_id || '');
  await needRole(db, pid, true);
  const round = await roundOf(db, pid, String(b.round_id || ''));
  const number = round.number;
  if (b.replace) {
    // los tests nuevos sustituyen a los del mismo nombre (sus interferencias anteriores se borran)
    const { data: all } = await db.from('clash_tests').select('id,name,sort_order,round_seq').eq('round_id', round.id);
    for (const t of (all ?? []).filter((x: any) => String(x.name).startsWith(REPL))) {
      const real = String(t.name).slice(REPL.length);
      const old = (all ?? []).filter((x: any) => x.name === real);
      for (const o of old) {
        const { error: e1 } = await db.from('clashes').delete().eq('test_id', o.id);
        fail(e1);
        const { error: e2 } = await db.from('clash_tests').delete().eq('id', o.id);
        fail(e2);
      }
      const { error: e3 } = await db
        .from('clash_tests')
        .update({ name: real, sort_order: old.length ? old[0].sort_order : t.sort_order, round_seq: old.length ? old[0].round_seq : null })
        .eq('id', t.id);
      fail(e3);
    }
  }
  const rows = await fetchAll<{ clash_key: string; test_name: string; status: string }>((a, z) =>
    db.from('clashes').select('clash_key,test_name,status').eq('round_id', round.id).order('seq').range(a, z)
  );
  const { data: testRows } = await db.from('clash_tests').select('id,name,test_type,tolerance,units,status').eq('round_id', round.id).order('sort_order');
  const tests: ClashTest[] = (testRows ?? []).map((t: any) => ({
    name: t.name,
    units: t.units,
    testType: t.test_type,
    tolerance: t.tolerance ?? undefined,
    status: t.status ?? undefined,
    results: rows.filter((r) => r.test_name === t.name).map((r) => ({ status: normStatus(r.status) } as any)),
  }));
  for (const t of tests) {
    const id = (testRows ?? []).find((x: any) => x.name === t.name)?.id;
    await db.from('clash_tests').update({ summary: testSummary(t) }).eq('id', id);
  }
  const newName = b.replace && typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 200) : undefined;
  const { error: stErr } = await db
    .from('rounds')
    .update({ stats: computeRoundStats(tests), models: Array.isArray(b.models) ? b.models : undefined, name: newName })
    .eq('id', round.id);
  if (newName) round.name = newName;
  fail(stErr);

  const keys = new Map<string, string>();
  rows.forEach((r) => keys.set(r.clash_key, r.test_name));
  const existing = await fetchAll<{ clash_key: string; tracking_status: string }>((a, z) =>
    db.from('clash_tracking').select('clash_key,tracking_status').eq('project_id', pid).range(a, z)
  );
  const have = new Map(existing.map((e) => [e.clash_key, e.tracking_status]));
  const newOnes = [...keys.entries()]
    .filter(([k]) => !have.has(k))
    .map(([k, test]) => ({ project_id: pid, clash_key: k, test_name: test, first_round: number, last_round: number }));
  for (let i = 0; i < newOnes.length; i += 400) {
    const { error } = await db.from('clash_tracking').insert(newOnes.slice(i, i + 400));
    fail(error);
  }
  const seen = [...keys.keys()].filter((k) => have.has(k));
  for (let i = 0; i < seen.length; i += 200)
    await db.from('clash_tracking').update({ last_round: number }).eq('project_id', pid).in('clash_key', seen.slice(i, i + 200));
  const reopened = [...keys.keys()].filter((k) => have.get(k) === 'resuelta' || have.get(k) === 'validada');
  for (let i = 0; i < reopened.length; i += 200)
    await db.from('clash_tracking').update({ tracking_status: 'abierta' }).eq('project_id', pid).in('clash_key', reopened.slice(i, i + 200));
  const { error: sErr } = await db.rpc('sync_round_tracking', { rid: round.id });
  if (sErr) console.warn('sync_round_tracking', sErr.message);
  return {
    ok: true,
    round,
    total: rows.length,
    new_keys: newOnes.length,
    persistent: seen.length,
    reopened: reopened.length,
    url: `https://coordinacion.bimloading.com/#/p/${pid}/rondas`,
  };
}

async function publishAbort(db: SupabaseClient, b: any) {
  const pid = String(b.project_id || '');
  await needRole(db, pid, true);
  if (b.replace) {
    // actualización de una ronda existente: solo se quita lo nuevo; la ronda queda como estaba
    const round = await roundOf(db, pid, String(b.round_id || ''));
    await dropReplacements(db, round.id);
    return { ok: true };
  }
  const { error } = await db.from('rounds').delete().eq('id', String(b.round_id || '')).eq('project_id', pid);
  fail(error);
  return { ok: true };
}

async function pull(db: SupabaseClient, b: any) {
  const pid = String(b.project_id || '');
  await needRole(db, pid, false);
  const round = await latestRound(db, pid, b.round_id);
  if (!round) return { round: null, clashes: [] };
  const clashes = await fetchAll<any>((a, z) =>
    db
      .from('clashes')
      .select(
        'clash_key,test_name,status,distance,grid_location,guid:data->>guid,name:data->>name,assignedTo:data->>assignedTo,approvedBy:data->>approvedBy,approvedDate:data->>approvedDate,resolvedBy:data->>resolvedBy,resolvedDate:data->>resolvedDate,priority:data->>priority,description:data->>description,clashPoint:data->clashPoint,imagePath:data->>imagePath'
      )
      .eq('round_id', round.id)
      .order('seq')
      .range(a, z)
  );
  if (b.test_name) {
    const tn = String(b.test_name).trim().toLowerCase();
    for (let i = clashes.length - 1; i >= 0; i--) if (String(clashes[i].test_name ?? '').trim().toLowerCase() !== tn) clashes.splice(i, 1);
  }
  const tracking = await fetchAll<any>((a, z) =>
    db
      .from('clash_tracking')
      .select('clash_key,tracking_status,responsible_email,responsible_discipline,due_date,priority,updated_at')
      .eq('project_id', pid)
      .range(a, z)
  );
  const comments = await fetchAll<any>((a, z) =>
    db.from('clash_comments').select('id,clash_key,round_number,author_name,body,status_change,created_at').eq('project_id', pid).order('created_at').range(a, z)
  );
  const trk = new Map(tracking.map((t) => [t.clash_key, t]));
  const com = new Map<string, any[]>();
  comments.forEach((c) => com.set(c.clash_key, [...(com.get(c.clash_key) ?? []), c]));
  return {
    server_time: new Date().toISOString(),
    round,
    clashes: clashes.map((c) => ({
      ...c,
      tracking: trk.get(c.clash_key) ?? null,
      comments: (com.get(c.clash_key) ?? []).map((m) => ({
        id: m.id,
        author: m.author_name ?? 'Usuario',
        body: (m.round_number ? `[R${m.round_number}] ` : '') + m.body,
        date: m.created_at,
        status_change: m.status_change,
      })),
    })),
  };
}

async function changes(db: SupabaseClient, b: any) {
  const pid = String(b.project_id || '');
  await needRole(db, pid, false);
  const since = String(b.since || new Date(Date.now() - 60_000).toISOString());
  const now = new Date().toISOString();
  const { data: trk, error: e1 } = await db
    .from('clash_tracking')
    .select('clash_key,tracking_status,responsible_email,responsible_discipline,due_date,priority,updated_at')
    .eq('project_id', pid)
    .gt('updated_at', since)
    .limit(1000);
  fail(e1);
  const { data: com, error: e2 } = await db
    .from('clash_comments')
    .select('id,clash_key,round_number,author_name,body,status_change,created_at')
    .eq('project_id', pid)
    .gt('created_at', since)
    .order('created_at')
    .limit(1000);
  fail(e2);
  const { data: last } = await db.from('rounds').select('id,number,name').eq('project_id', pid).order('number', { ascending: false }).limit(1).maybeSingle();
  const { data: sync } = await db
    .from('sync_requests')
    .select('id,round_id,test_name,requested_name,created_at')
    .eq('project_id', pid)
    .eq('direction', 'to_navisworks')
    .is('applied_at', null)
    .order('created_at')
    .limit(20);
  return {
    server_time: now,
    latest_round: last ?? null,
    sync_requests: sync ?? [],
    tracking: trk ?? [],
    comments: (com ?? []).map((m: any) => ({
      id: m.id,
      clash_key: m.clash_key,
      author: m.author_name ?? 'Usuario',
      body: (m.round_number ? `[R${m.round_number}] ` : '') + m.body,
      date: m.created_at,
    })),
  };
}

async function comment(db: SupabaseClient, b: any, jwt: string) {
  const pid = String(b.project_id || '');
  await needRole(db, pid, true);
  const body = String(b.body || '').trim();
  if (!body || !b.clash_key) throw new HttpError(400, 'Falta el comentario o la interferencia.');
  const me = await userName(db, jwt);
  const r = await latestRound(db, pid, b.round_id);
  const { data, error } = await db
    .from('clash_comments')
    .insert({ project_id: pid, clash_key: b.clash_key, body, author_id: me.id, author_name: me.name, round_number: r?.number ?? null })
    .select('id,created_at')
    .single();
  fail(error);
  return { ok: true, comment: { ...data, author: me.name, body: (r?.number ? `[R${r.number}] ` : '') + body } };
}

const TRK = ['abierta', 'en_proceso', 'resuelta', 'validada', 'no_aplica'];
async function setTracking(db: SupabaseClient, b: any) {
  const pid = String(b.project_id || '');
  await needRole(db, pid, true);
  const keys: string[] = (b.clash_keys ?? []).map(String);
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (b.tracking_status) {
    if (!TRK.includes(b.tracking_status)) throw new HttpError(400, 'Estado de seguimiento no válido.');
    patch.tracking_status = b.tracking_status;
  }
  if ('responsible_email' in b) patch.responsible_email = b.responsible_email || null;
  if ('priority' in b && ['alta', 'media', 'baja'].includes(b.priority)) patch.priority = b.priority;
  for (let i = 0; i < keys.length; i += 200) {
    const { error } = await db.from('clash_tracking').update(patch).eq('project_id', pid).in('clash_key', keys.slice(i, i + 200));
    fail(error);
  }
  return { ok: true, updated: keys.length };
}

const SYNC_FIELDS = ['assignedTo', 'approvedBy', 'approvedDate', 'resolvedBy', 'resolvedDate', 'description', 'priority'] as const;
const stripRound = (t: string) => String(t ?? '').replace(/^\[R\d+\]\s*/, '').trim();

// Navisworks → plataforma: Assigned To, Approved By / Date, Resolved By / Date, Status, Priority, Description y comentarios nuevos
async function pushStatus(db: SupabaseClient, b: any, jwt: string) {
  const pid = String(b.project_id || '');
  await needRole(db, pid, true);
  const round = await latestRound(db, pid, b.round_id);
  if (!round) throw new HttpError(400, 'El proyecto no tiene rondas.');
  const testName = b.test_name ? String(b.test_name).trim().toLowerCase() : null;
  const items: any[] = b.items ?? [];
  const byKey = new Map(items.map((i) => [String(i.clash_key), i]));
  const keys = [...byKey.keys()];
  let changed = 0;
  const matched: { key: string; data: any; it: any }[] = [];
  for (let i = 0; i < keys.length; i += 200) {
    const { data, error } = await db.from('clashes').select('id,clash_key,test_name,status,data').eq('round_id', round.id).in('clash_key', keys.slice(i, i + 200));
    fail(error);
    for (const row of data ?? []) {
      if (testName && String(row.test_name ?? '').trim().toLowerCase() !== testName) continue;
      const it = byKey.get(row.clash_key)!;
      const d = { ...(row.data as any) };
      matched.push({ key: row.clash_key, data: d, it });
      let dirty = false;
      if (it.status && normStatus(it.status) !== row.status) {
        d.status = normStatus(it.status);
        dirty = true;
      }
      for (const f of SYNC_FIELDS)
        if (it[f] !== undefined && String(it[f] ?? '') !== String(d[f] ?? '')) {
          d[f] = it[f] === '' || it[f] === null ? undefined : it[f];
          dirty = true;
        }
      if (!dirty) continue;
      const { error: e2 } = await db.from('clashes').update({ data: d, status: d.status ?? row.status }).eq('id', row.id);
      fail(e2);
      changed++;
    }
  }
  // comentarios de Navisworks que la plataforma aún no tiene
  let commentsAdded = 0;
  const withComments = matched.filter((m) => Array.isArray(m.it.comments) && m.it.comments.length);
  if (withComments.length) {
    const me = await userName(db, jwt);
    const have = new Map<string, Set<string>>();
    const ck = withComments.map((m) => m.key);
    for (let i = 0; i < ck.length; i += 200) {
      const { data } = await db.from('clash_comments').select('clash_key,body').eq('project_id', pid).in('clash_key', ck.slice(i, i + 200));
      for (const c of data ?? []) {
        if (!have.has(c.clash_key)) have.set(c.clash_key, new Set());
        have.get(c.clash_key)!.add(stripRound(c.body));
      }
    }
    const rows: any[] = [];
    for (const m of withComments) {
      const set = have.get(m.key) ?? new Set<string>();
      for (const c of m.data.comments ?? []) set.add(stripRound(c.body)); // los que ya venían del XML / publicación
      for (const c of m.it.comments) {
        const body = stripRound(c.body);
        if (!body || set.has(body)) continue;
        set.add(body);
        rows.push({ project_id: pid, clash_key: m.key, body, author_id: me.id, author_name: c.author || me.name, round_number: round.number });
      }
      have.set(m.key, set);
    }
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await db.from('clash_comments').insert(rows.slice(i, i + 200));
      fail(error);
    }
    commentsAdded = rows.length;
  }
  if (changed) {
    // conteos por estatus de la ronda
    const rows = await fetchAll<{ status: string }>((a, z) => db.from('clashes').select('status').eq('round_id', round.id).range(a, z));
    const { data: r } = await db.from('rounds').select('stats').eq('id', round.id).single();
    const st: any = { ...(r?.stats ?? {}), total: rows.length, new: 0, active: 0, reviewed: 0, approved: 0, resolved: 0 };
    rows.forEach((x) => x.status in st && st[x.status]++);
    await db.from('rounds').update({ stats: st }).eq('id', round.id);
    const { error: sErr } = await db.rpc('sync_round_tracking', { rid: round.id });
    if (sErr) console.warn('sync_round_tracking', sErr.message);
  }
  // historial de sincronizaciones
  const me = await userName(db, jwt).catch(() => null);
  await db.from('sync_requests').insert({
    project_id: pid,
    round_id: round.id,
    test_name: b.test_name ?? null,
    direction: 'to_platform',
    requested_name: me?.name ?? null,
    applied_at: new Date().toISOString(),
    applied_name: me?.name ?? null,
    result: { matched: matched.length, changed, comments: commentsAdded },
  });
  return { ok: true, round, matched: matched.length, changed, comments_added: commentsAdded };
}

// Navisworks avisa que ya aplicó una sincronización pedida desde la plataforma
async function syncDone(db: SupabaseClient, b: any, jwt: string) {
  const pid = String(b.project_id || '');
  await needRole(db, pid, true);
  const me = await userName(db, jwt);
  const { error } = await db
    .from('sync_requests')
    .update({ applied_at: new Date().toISOString(), applied_name: me.name, result: b.result ?? null })
    .eq('project_id', pid)
    .eq('id', String(b.id || ''));
  fail(error);
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const b = await req.json();
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    switch (b.action) {
      case 'projects':
        return json(await projects(db, jwt));
      case 'publish_begin':
        return json(await publishBegin(db, b));
      case 'publish_append':
        return json(await publishAppend(db, b));
      case 'publish_commit':
        return json(await publishCommit(db, b));
      case 'publish_abort':
        return json(await publishAbort(db, b));
      case 'pull':
        return json(await pull(db, b));
      case 'changes':
        return json(await changes(db, b));
      case 'comment':
        return json(await comment(db, b, jwt));
      case 'set_tracking':
        return json(await setTracking(db, b));
      case 'push_status':
        return json(await pushStatus(db, b, jwt));
      case 'sync_done':
        return json(await syncDone(db, b, jwt));
      default:
        return json({ error: `Acción desconocida: ${b.action}` }, 400);
    }
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    return json({ error: (e as Error).message }, status);
  }
});
