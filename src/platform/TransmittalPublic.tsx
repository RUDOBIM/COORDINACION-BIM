import { useState } from 'react';
import { supabase } from './supabase';
import { fmtSize, tCode } from './transmittals';
import { Button, Logo, inputCls } from './ui';
import { Download, FileText, Loader2, Send } from 'lucide-react';

interface PublicT {
  number: number;
  title: string;
  message: string | null;
  sender_name: string | null;
  sender_email: string | null;
  sender_company: string | null;
  created_at: string;
  project: string;
  project_code: string;
  recipient: { name: string; email: string };
  recipients: { name: string; company: string }[];
  files: { name: string; path: string; size: number; storage_path: string }[];
}

/** Página pública del transmittal (#/t/<token>): no requiere cuenta, solo el correo de un destinatario. */
export function TransmittalPublic({ token }: { token: string }) {
  const key = `bl-tr-${token}`;
  const [email, setEmail] = useState(() => sessionStorage.getItem(key) ?? '');
  const [t, setT] = useState<PublicT | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [dl, setDl] = useState<string | null>(null);

  const call = async (body: Record<string, unknown>) => {
    const { data, error } = await supabase.functions.invoke('transmittal-public', { body: { token, email, ...body } });
    if (error) {
      let msg = error.message;
      try {
        msg = (await (error as any).context?.json())?.error ?? msg;
      } catch {
        /* ignore */
      }
      throw new Error(msg);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  };

  const open = async () => {
    setBusy(true);
    setErr('');
    try {
      const d = await call({ action: 'open' });
      sessionStorage.setItem(key, email);
      setT(d);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const download = async (f: PublicT['files'][number]) => {
    setDl(f.storage_path);
    try {
      const d = await call({ action: 'download', path: f.storage_path });
      window.location.href = d.url;
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setTimeout(() => setDl(null), 1200);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="bg-slate-900 text-white px-6 py-3 flex items-center gap-3">
        <Logo dark />
        <span className="text-slate-400 text-sm">· Transmittal</span>
      </header>
      <main className="max-w-4xl mx-auto p-6">
        {!t ? (
          <div className="bg-white rounded-xl border p-6 max-w-md mx-auto mt-10">
            <Send className="w-8 h-8 text-blue-600" />
            <h1 className="text-xl font-bold text-slate-800 mt-2">Recibiste un transmittal</h1>
            <p className="text-sm text-slate-500 mt-1">Escribe el correo al que te lo enviaron para ver y descargar los archivos.</p>
            <input
              type="email"
              className={inputCls + ' mt-4'}
              placeholder="tu.correo@empresa.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && email && open()}
            />
            {err && <p className="text-xs text-red-600 mt-2">{err}</p>}
            <Button className="mt-4 w-full" onClick={open} disabled={!email || busy} loading={busy}>Ver archivos</Button>
          </div>
        ) : (
          <div className="bg-white rounded-xl border p-6">
            <div className="text-xs text-slate-500">{t.project}{t.project_code ? ` · ${t.project_code}` : ''}</div>
            <h1 className="text-2xl font-bold text-slate-800">{tCode(t.number)} · {t.title}</h1>
            <div className="text-sm text-slate-600 mt-1">
              Enviado por <b>{t.sender_name}</b>{t.sender_company ? ` (${t.sender_company})` : ''} el {new Date(t.created_at).toLocaleString('es-MX')}
            </div>
            <div className="text-xs text-slate-500 mt-1">Para: {t.recipients.map((r) => r.name + (r.company ? ` (${r.company})` : '')).join(', ')}</div>
            {t.message && <div className="mt-4 bg-slate-50 border rounded-lg p-3 text-sm whitespace-pre-wrap">{t.message}</div>}
            {err && <p className="text-xs text-red-600 mt-3">{err}</p>}
            <div className="mt-5 text-xs font-bold text-slate-500 uppercase">Archivos ({t.files.length}) · {fmtSize(t.files.reduce((a, f) => a + f.size, 0))}</div>
            <div className="mt-2 border rounded-lg divide-y">
              {t.files.map((f) => (
                <div key={f.storage_path} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 truncate">{f.name}</div>
                    <div className="text-[11px] text-slate-400 truncate">{f.path}</div>
                  </div>
                  <span className="ml-auto text-xs text-slate-500 whitespace-nowrap">{fmtSize(f.size)}</span>
                  <Button size="sm" variant="outline" onClick={() => download(f)} disabled={dl === f.storage_path}>
                    {dl === f.storage_path ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Descargar
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
