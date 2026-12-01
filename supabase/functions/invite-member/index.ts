// Envía la invitación por correo a un integrante del equipo (Supabase Auth).
// Solo un Administrador u Operativo del proyecto puede invitar.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { project_id, email, full_name, redirect_to } = await req.json();
    if (!project_id || !email) return json({ error: 'Faltan datos (proyecto y correo).' }, 400);

    const url = Deno.env.get('SUPABASE_URL')!;
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: role, error: rErr } = await caller.rpc('my_role', { pid: project_id });
    if (rErr) return json({ error: rErr.message }, 400);
    if (role !== 'admin' && role !== 'operativo') return json({ error: 'Solo un Administrador u Operativo puede invitar.' }, 403);

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { error } = await admin.auth.admin.inviteUserByEmail(String(email).trim().toLowerCase(), {
      redirectTo: redirect_to || undefined,
      data: full_name ? { full_name } : undefined,
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) return json({ ok: true, already: true });
      return json({ error: error.message }, 400);
    }
    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
