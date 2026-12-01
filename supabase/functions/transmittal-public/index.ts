// Página pública de un Transmittal: el destinatario abre el enlace, confirma su correo y descarga los archivos.
// No requiere cuenta en la plataforma; solo pueden entrar los correos que están en la lista de destinatarios.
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
    const { token, email, action, path } = await req.json();
    if (!token || !email) return json({ error: 'Faltan datos.' }, 400);
    const mail = String(email).trim().toLowerCase();
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { data: t, error } = await admin
      .from('transmittals')
      .select('id,project_id,number,title,message,sender_name,sender_email,sender_company,recipients,files,status,created_at,projects(name,code)')
      .eq('public_token', token)
      .maybeSingle();
    if (error) return json({ error: error.message }, 400);
    if (!t || t.status === 'anulado') return json({ error: 'Este transmittal no existe o fue anulado.' }, 404);
    const rec = (t.recipients as any[]).find((r) => String(r.email ?? '').toLowerCase() === mail);
    if (!rec) return json({ error: 'Este correo no está en la lista de destinatarios del transmittal.' }, 403);

    if (action === 'download') {
      const f = (t.files as any[]).find((x) => x.storage_path === path);
      if (!f) return json({ error: 'Archivo no encontrado.' }, 404);
      const { data: s, error: e2 } = await admin.storage.from('transmittals').createSignedUrl(f.storage_path, 600, { download: f.name });
      if (e2) return json({ error: e2.message }, 400);
      await admin.from('transmittal_events').insert({ transmittal_id: t.id, email: mail, kind: 'download', file_path: f.storage_path });
      return json({ url: s.signedUrl });
    }

    await admin.from('transmittal_events').insert({ transmittal_id: t.id, email: mail, kind: 'view' });
    return json({
      number: t.number,
      title: t.title,
      message: t.message,
      sender_name: t.sender_name,
      sender_email: t.sender_email,
      sender_company: t.sender_company,
      created_at: t.created_at,
      project: (t as any).projects?.name ?? '',
      project_code: (t as any).projects?.code ?? '',
      recipient: rec,
      recipients: (t.recipients as any[]).map((r) => ({ name: r.name, company: r.company })),
      files: (t.files as any[]).map((f) => ({ name: f.name, path: f.path, size: f.size, storage_path: f.storage_path })),
    });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
