import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useProject } from './ProjectShell';
import { ensurePermission, roundFolderName } from './archive';
import { useArchive } from './ArchiveCard';
import type { Round } from './types';
import {
  companyFromEmail,
  createTransmittal,
  downloadTransmittalFile,
  fmtSize,
  initials,
  listTransmittals,
  logView,
  memberToRecipient,
  openMail,
  publicLink,
  readDir,
  setTransmittalStatus,
  tCode,
  walkFiles,
  type FsNode,
  type TEvent,
  type TFile,
  type TRecipient,
  type Transmittal,
} from './transmittals';
import { Button, Empty, Modal, Progress, inputCls, cx } from './ui';
import { downloadTransmittalPdf } from './transmittalPdf';
import {
  Ban,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FileDown,
  FileText,
  Folder,
  FolderOpen,
  Loader2,
  Mail,
  MoreVertical,
  Plus,
  Search,
  Send,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';

/** Árbol de carpetas a partir de los archivos elegidos con «Elegir carpeta» (webkitRelativePath). */
function treeFromFiles(fl: File[]): FsNode {
  const top = (fl[0] as any).webkitRelativePath?.split('/')[0] || 'Carpeta';
  const root: FsNode = { name: top, path: top, kind: 'directory', handle: null, children: [] };
  const dirs = new Map<string, FsNode>([[top, root]]);
  for (const f of fl) {
    const rel: string = (f as any).webkitRelativePath || `${top}/${f.name}`;
    if (/(^|\/)(\.|~\$)/.test(rel) || /desktop\.ini$/i.test(rel)) continue;
    const parts = rel.split('/');
    let parent = root;
    for (let i = 1; i < parts.length - 1; i++) {
      const p = parts.slice(0, i + 1).join('/');
      let d = dirs.get(p);
      if (!d) {
        d = { name: parts[i], path: p, kind: 'directory', handle: null, children: [] };
        dirs.set(p, d);
        parent.children!.push(d);
      }
      parent = d;
    }
    parent.children!.push({ name: f.name, path: rel, kind: 'file', handle: f, size: f.size, modified: f.lastModified });
  }
  const sort = (n: FsNode) => {
    n.children?.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, 'es', { numeric: true }) : a.kind === 'directory' ? -1 : 1));
    n.children?.forEach(sort);
  };
  sort(root);
  return root;
}

const MAX_FILE = 50 * 1024 * 1024; // límite por archivo del almacenamiento en la nube
const COLORS = ['#f59e8b', '#7dd3c0', '#a5b4fc', '#fcd34d', '#f9a8d4', '#93c5fd', '#bef264'];
const colorOf = (s: string) => COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

function Avatar({ label, title }: { label: string; title?: string }) {
  return (
    <span title={title} className="w-7 h-7 rounded-full border-2 border-white text-[11px] font-bold text-slate-800 flex items-center justify-center shrink-0" style={{ background: colorOf(label) }}>
      {initials(label)}
    </span>
  );
}

export function TransmittalPanel() {
  const { project, rounds, canEdit, canCoordinate, session, toast } = useProject();
  const [data, setData] = useState<{ list: Transmittal[]; events: TEvent[] } | null>(null);
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Transmittal | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const myEmail = (session.user.email ?? '').toLowerCase();

  const load = async () => {
    try {
      setData(await listTransmittals(project.id));
    } catch (e) {
      toast.err(e);
    }
  };
  useEffect(() => {
    load();
  }, [project.id]);

  const stats = (t: Transmittal) => {
    const ev = data?.events.filter((e) => e.transmittal_id === t.id) ?? [];
    const rec = new Set(t.recipients.map((r) => r.email.toLowerCase()));
    const seen = new Set(ev.filter((e) => rec.has(e.email)).map((e) => e.email));
    const dl = new Set(ev.filter((e) => e.kind === 'download' && rec.has(e.email)).map((e) => e.email));
    return { seen: seen.size, dl: dl.size, n: rec.size };
  };

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.list ?? []).filter((t) => !s || [t.title, tCode(t.number), String(t.number)].some((x) => x.toLowerCase().includes(s)));
  }, [data, q]);

  const exportAll = () => {
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['ID', 'Título', 'Estado', 'Ronda', 'Fecha', 'Enviado por', 'Empresa remitente', 'Destinatarios', 'Empresas destinatarias', 'Visto', 'Descargado', 'Archivos', 'Enlace'];
    const lines = (data?.list ?? []).map((t) => {
      const st = stats(t);
      const r = rounds.find((x) => x.id === t.round_id);
      return [
        tCode(t.number), t.title, t.status, r ? `R${r.number} · ${r.name}` : '', new Date(t.created_at).toLocaleString('es-MX'),
        t.sender_name, t.sender_company, t.recipients.map((x) => `${x.name} <${x.email}>`).join('; '),
        [...new Set(t.recipients.map((x) => x.company).filter(Boolean))].join(', '), `${st.seen}/${st.n}`, `${st.dl}/${st.n}`,
        t.files.map((f) => f.path).join('; '), publicLink(t),
      ].map(esc).join(',');
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + [head.map(esc).join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `Transmittals_${(project.code || project.name).replace(/[^\w.-]+/g, '_')}.csv`;
    a.click();
  };

  const pdf = (t: Transmittal) => {
    const r = rounds.find((x) => x.id === t.round_id);
    try {
      downloadTransmittalPdf(t, { projectName: project.name, projectCode: project.code, roundLabel: r ? `R${r.number} · ${r.name}` : '', events: data?.events.filter((e) => e.transmittal_id === t.id) ?? [] });
    } catch (e) {
      toast.err(e);
    }
  };

  const copyLink = async (t: Transmittal) => {
    await navigator.clipboard.writeText(publicLink(t));
    toast.ok('Enlace copiado.');
  };

  return (
    <div className="max-w-[1500px] mx-auto p-4 sm:p-6 flex flex-col gap-4" onClick={() => setMenu(null)}>
      <div className="bg-white rounded-xl border p-5 min-h-[calc(100vh-150px)] flex flex-col">
        <h1 className="text-2xl font-semibold text-slate-800">Transmittal</h1>
        <p className="text-xs text-slate-500 mt-1">Envío formal de archivos de cada ronda (desde la carpeta de OneDrive del proyecto) con registro de quién lo vio y descargó.</p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {canEdit && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="w-4 h-4" /> Crear Transmittal
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button variant="outline" onClick={exportAll} disabled={!data?.list.length}>
              <Upload className="w-4 h-4" /> Exportar todo
            </Button>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-slate-400" />
              <input className={inputCls + ' !pl-8 !w-80'} placeholder="Buscar por título de transmittal o ID" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="mt-4 border rounded-lg overflow-auto flex-1 min-h-[420px]">
          {data === null ? (
            <div className="p-10 flex justify-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
          ) : !rows.length ? (
            <Empty icon={<Send className="w-10 h-10" />} title={data.list.length ? 'Sin resultados' : 'Aún no hay transmittals'}>
              {data.list.length ? 'Prueba con otra búsqueda.' : 'Crea el primero para enviar archivos de una ronda.'}
            </Empty>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="p-3 font-semibold">Estado</th>
                  <th className="font-semibold">ID</th>
                  <th className="font-semibold">Título</th>
                  <th className="font-semibold">Ronda</th>
                  <th className="font-semibold">Enviado por</th>
                  <th className="font-semibold">Empresa remitente</th>
                  <th className="font-semibold">Destinatarios</th>
                  <th className="font-semibold">Empresa del destinatario</th>
                  <th className="font-semibold">Visto</th>
                  <th className="font-semibold">Descargado</th>
                  <th className="font-semibold">Fecha</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const st = stats(t);
                  const r = rounds.find((x) => x.id === t.round_id);
                  return (
                    <tr key={t.id} className="border-t hover:bg-blue-50/40 cursor-pointer" onClick={() => setOpen(t)}>
                      <td className="p-3">
                        <span className={cx('inline-flex items-center gap-2', t.status === 'anulado' && 'text-slate-400 line-through')}>
                          <span className={cx('w-1 h-6 rounded', t.status === 'anulado' ? 'bg-slate-300' : 'bg-blue-600')} />
                          {t.status === 'anulado' ? 'Anulado' : 'Enviado'}
                        </span>
                      </td>
                      <td className="font-mono text-xs">{tCode(t.number)}</td>
                      <td className="max-w-[240px] truncate font-semibold text-slate-800" title={t.title}>{t.title}</td>
                      <td className="text-xs whitespace-nowrap">{r ? `R${r.number}` : '—'}</td>
                      <td>
                        <span className="flex items-center gap-1.5 max-w-[180px]">
                          <Avatar label={t.sender_name || t.sender_email || '?'} />
                          <span className="truncate" title={t.sender_email ?? ''}>{t.sender_name}</span>
                        </span>
                      </td>
                      <td className="text-xs">{t.sender_company || '—'}</td>
                      <td>
                        <span className="flex -space-x-2">
                          {t.recipients.slice(0, 2).map((x) => <Avatar key={x.email} label={x.name || x.email} title={`${x.name} <${x.email}>`} />)}
                          {t.recipients.length > 2 && (
                            <span className="w-7 h-7 rounded-full border-2 border-white bg-slate-100 text-[11px] font-semibold flex items-center justify-center">+{t.recipients.length - 2}</span>
                          )}
                        </span>
                      </td>
                      <td className="text-xs max-w-[180px] truncate">{[...new Set(t.recipients.map((x) => x.company).filter(Boolean))].join(', ') || '—'}</td>
                      <td className="text-xs">{st.seen}/{st.n}</td>
                      <td className="text-xs">{st.dl}/{st.n}</td>
                      <td className="text-xs whitespace-nowrap">{new Date(t.created_at).toLocaleDateString('es-MX')}</td>
                      <td className="relative pr-2" onClick={(e) => e.stopPropagation()}>
                        <button className="p-1.5 rounded hover:bg-slate-100" onClick={() => setMenu(menu === t.id ? null : t.id)} aria-label="Opciones">
                          <MoreVertical className="w-4 h-4" />
                        </button>
                        {menu === t.id && (
                          <div className="absolute right-2 top-9 z-20 bg-white border rounded-lg shadow-lg py-1 w-48 text-sm">
                            <button className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2" onClick={() => { setMenu(null); setOpen(t); }}><Eye className="w-4 h-4" /> Ver detalle</button>
                            <button className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2" onClick={() => { setMenu(null); copyLink(t); }}><Copy className="w-4 h-4" /> Copiar enlace</button>
                            <button className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2" onClick={() => { setMenu(null); openMail(t, project.name); }}><Mail className="w-4 h-4" /> Enviar por correo</button>
                            <button className="w-full text-left px-3 py-1.5 hover:bg-slate-50 flex items-center gap-2" onClick={() => { setMenu(null); pdf(t); }}><FileDown className="w-4 h-4" /> Descargar PDF</button>
                            {canCoordinate && t.status !== 'anulado' && (
                              <button
                                className="w-full text-left px-3 py-1.5 hover:bg-red-50 text-red-600 flex items-center gap-2"
                                onClick={async () => {
                                  setMenu(null);
                                  if (!confirm(`¿Anular ${tCode(t.number)}? Los destinatarios ya no podrán descargar sus archivos.`)) return;
                                  try {
                                    await setTransmittalStatus(t.id, 'anulado');
                                    load();
                                  } catch (e) {
                                    toast.err(e);
                                  }
                                }}
                              >
                                <Ban className="w-4 h-4" /> Anular
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {creating && (
        <CreateTransmittal
          onClose={() => setCreating(false)}
          onCreated={(t, mail) => {
            setCreating(false);
            load();
            setOpen(t);
            if (mail) openMail(t, project.name);
          }}
        />
      )}
      {open && <TransmittalDetail t={open} events={data?.events.filter((e) => e.transmittal_id === open.id) ?? []} myEmail={myEmail} onClose={() => { setOpen(null); load(); }} />}
    </div>
  );
}

// ------------------------------------------------------------ Crear
function CreateTransmittal({ onClose, onCreated }: { onClose: () => void; onCreated: (t: Transmittal, mail: boolean) => void }) {
  const { project, rounds, members, session, userName, toast } = useProject();
  const archive = useArchive();
  const [title, setTitle] = useState('');
  const [roundId, setRoundId] = useState(rounds[rounds.length - 1]?.id ?? '');
  const [company, setCompany] = useState(companyFromEmail(session.user.email));
  const [recipients, setRecipients] = useState<TRecipient[]>([]);
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<(TFile & { handle: any })[]>([]);
  const [picker, setPicker] = useState(false);
  const [pickedTree, setPickedTree] = useState<FsNode | null>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const [recPicker, setRecPicker] = useState(false);
  const [mail, setMail] = useState(true);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);
  const round = rounds.find((r) => r.id === roundId);

  const big = files.filter((f) => f.size > MAX_FILE);
  const total = files.reduce((a, f) => a + f.size, 0);
  const ok = title.trim() && recipients.length && files.length && !big.length && !progress;

  const create = async () => {
    try {
      const t = await createTransmittal(
        {
          projectId: project.id,
          title,
          message,
          roundId: roundId || null,
          senderName: userName,
          senderEmail: session.user.email ?? '',
          senderCompany: company,
          recipients,
          files,
        },
        (msg, pct) => setProgress({ msg, pct })
      );
      toast.ok(`${tCode(t.number)} creado.`);
      onCreated(t, mail);
    } catch (e) {
      setProgress(null);
      toast.err(e);
    }
  };

  return (
    <Modal title="Crear Transmittal" onClose={() => !progress && onClose()} wide>
      <div className="flex flex-col gap-4 text-sm">
        <section>
          <div className="text-xs font-bold text-slate-500 uppercase mb-2">Información general</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="md:col-span-2">
              <span className="font-semibold text-slate-700">Título <span className="text-red-500">*</span></span>
              <input className={inputCls + ' mt-1'} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej. 03.01.4400.04 EJE" />
            </label>
            <label>
              <span className="font-semibold text-slate-700">Ronda</span>
              <select className={inputCls + ' mt-1'} value={roundId} onChange={(e) => { setRoundId(e.target.value); setFiles([]); }}>
                {[...rounds].reverse().map((r) => <option key={r.id} value={r.id}>R{r.number} · {r.name}</option>)}
              </select>
            </label>
          </div>

          <div className="mt-3">
            <span className="font-semibold text-slate-700">Destinatarios <span className="text-red-500">*</span></span>
            <p className="text-[11px] text-slate-500">Integrantes del equipo con correo o correos agregados a mano. Todos los destinatarios pueden descargar los archivos con el enlace del transmittal.</p>
            <div className="mt-1 min-h-[42px] border rounded-md px-2 py-1.5 flex flex-wrap items-center gap-1.5 cursor-text" onClick={() => setRecPicker(true)}>
              {recipients.map((r) => (
                <span key={r.email} className="inline-flex items-center gap-1 bg-blue-50 border border-blue-200 text-blue-800 rounded-full pl-1 pr-2 py-0.5 text-xs">
                  <Avatar label={r.name || r.email} />
                  <b>{r.name}</b> <span className="text-blue-500">{r.email}</span>
                  {r.company && <span className="text-[10px] bg-white rounded px-1">{r.company}</span>}
                  <button onClick={(e) => { e.stopPropagation(); setRecipients(recipients.filter((x) => x.email !== r.email)); }} className="ml-0.5 hover:text-red-600"><X className="w-3 h-3" /></button>
                </span>
              ))}
              <span className="text-slate-400 text-xs flex items-center gap-1"><UserPlus className="w-4 h-4" /> Agregar destinatarios…</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-3">
            <label className="md:col-span-2">
              <span className="font-semibold text-slate-700">Mensaje</span>
              <textarea className={inputCls + ' mt-1 min-h-[70px]'} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Escribe un mensaje para incluirlo en el transmittal." />
            </label>
            <label>
              <span className="font-semibold text-slate-700">Empresa remitente</span>
              <input className={inputCls + ' mt-1'} value={company} onChange={(e) => setCompany(e.target.value)} />
            </label>
          </div>
        </section>

        <section>
          <div className="text-xs font-bold text-slate-500 uppercase mb-2">Archivos del transmittal</div>
          <input
            ref={dirInput}
            type="file"
            hidden
            multiple
            {...({ webkitdirectory: '', directory: '' } as any)}
            onChange={(e) => {
              const fl = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (!fl.length) return;
              setPickedTree(treeFromFiles(fl));
              setPicker(true);
            }}
          />
          <>
              <div className="flex flex-wrap items-center gap-3">
                <span>Total <b>{files.length} archivos</b> · {fmtSize(total)}</span>
                {archive.handle ? (
                  <Button size="sm" variant="outline" disabled={!round} onClick={() => { setPickedTree(null); setPicker(true); }}>
                    <FolderOpen className="w-4 h-4" /> Seleccionar archivos de OneDrive
                  </Button>
                ) : null}
                <Button size="sm" variant={archive.handle ? 'ghost' : 'outline'} disabled={!round} onClick={() => dirInput.current?.click()}>
                  <FolderOpen className="w-4 h-4" /> {archive.handle ? 'Elegir otra carpeta…' : 'Elegir la carpeta de la ronda (OneDrive)'}
                </Button>
                {round && archive.handle && <span className="text-[11px] text-slate-500 truncate">Carpeta: {archive.handle?.name}\RONDAS\{roundFolderName(round)}</span>}
              </div>
              {!archive.handle && round && (
                <p className="text-[11px] text-slate-500 mt-1">
                  En la ventana de Windows ve a tu carpeta de OneDrive del proyecto → <b>RONDAS</b> → <b>{roundFolderName(round)}</b> (o la carpeta que quieras enviar) y pulsa <b>Cargar</b>. El navegador te pedirá confirmar: elige <b>Cargar</b> / <b>Subir</b>. No se sube nada hasta que pulses <b>Crear</b>.
                </p>
              )}
              {big.length > 0 && (
                <p className="text-xs text-red-600 mt-1">{big.length} archivo(s) superan 50 MB, el límite por archivo de la nube: quítalos o compártelos por otro medio.</p>
              )}
              <div className="mt-2 border rounded-lg overflow-auto max-h-[260px]">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-left text-slate-500 sticky top-0">
                    <tr><th className="p-2">Nombre</th><th>Ruta</th><th>Tamaño</th><th>Última modificación</th><th /></tr>
                  </thead>
                  <tbody>
                    {files.map((f) => (
                      <tr key={f.path} className={cx('border-t', f.size > MAX_FILE && 'bg-red-50')}>
                        <td className="p-2 font-semibold flex items-center gap-1.5"><FileText className="w-4 h-4 text-slate-400 shrink-0" />{f.name}</td>
                        <td className="text-slate-500 max-w-[320px] truncate" title={f.path}>{f.path}</td>
                        <td className="whitespace-nowrap">{fmtSize(f.size)}</td>
                        <td className="whitespace-nowrap">{new Date(f.modified).toLocaleString('es-MX')}</td>
                        <td className="pr-2"><button onClick={() => setFiles(files.filter((x) => x.path !== f.path))} className="p-1 rounded hover:bg-slate-100" title="Quitar"><X className="w-3.5 h-3.5" /></button></td>
                      </tr>
                    ))}
                    {!files.length && <tr><td colSpan={5} className="p-6 text-center text-slate-400">Sin archivos seleccionados.</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
        </section>

        {progress && <Progress pct={progress.pct} label={progress.msg} />}

        <div className="flex items-center gap-3 border-t pt-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={mail} onChange={(e) => setMail(e.target.checked)} /> Abrir mi correo para enviarlo a los destinatarios
          </label>
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={onClose} disabled={!!progress}>Cancelar</Button>
            <Button onClick={create} disabled={!ok} loading={!!progress}>Crear</Button>
          </div>
        </div>
      </div>

      {recPicker && <RecipientPicker value={recipients} onClose={() => setRecPicker(false)} onSave={(v) => { setRecipients(v); setRecPicker(false); }} members={members} />}
      {picker && round && (pickedTree || archive.handle) && (
        <OneDrivePicker
          root={archive.handle}
          rootNode={pickedTree}
          round={round}
          selected={files.map((f) => f.path)}
          onClose={() => setPicker(false)}
          onSave={(nodes) => {
            setFiles(nodes.map((n) => ({ name: n.name, path: n.path, size: n.size ?? 0, modified: n.modified ?? 0, handle: n.handle })));
            setPicker(false);
          }}
        />
      )}
    </Modal>
  );
}

// ------------------------------------------------------------ Destinatarios
function RecipientPicker({ value, members, onClose, onSave }: { value: TRecipient[]; members: ReturnType<typeof useProject>['members']; onClose: () => void; onSave: (v: TRecipient[]) => void }) {
  const [sel, setSel] = useState<TRecipient[]>(value);
  const [q, setQ] = useState('');
  const [manual, setManual] = useState({ email: '', name: '', company: '' });
  const [tab, setTab] = useState<'usuario' | 'empresa'>('usuario');
  const list = members.filter((m) => m.email).map(memberToRecipient);
  const shown = list.filter((r) => !q || [r.name, r.email, r.company].some((x) => x.toLowerCase().includes(q.toLowerCase())));
  const has = (e: string) => sel.some((x) => x.email === e);
  const toggle = (r: TRecipient) => setSel(has(r.email) ? sel.filter((x) => x.email !== r.email) : [...sel, r]);
  const companies = [...new Set(list.map((r) => r.company).filter(Boolean))].sort();
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(manual.email.trim());
  const addManual = () => {
    const email = manual.email.trim().toLowerCase();
    if (!validEmail || has(email)) return;
    setSel([...sel, { email, name: manual.name.trim() || email.split('@')[0], company: manual.company.trim().toUpperCase() || companyFromEmail(email), member_id: null }]);
    setManual({ email: '', name: '', company: '' });
  };

  return (
    <div className="fixed inset-0 z-[260] bg-slate-900/40 flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3 border-b">
          <h3 className="font-bold text-slate-800 text-lg">Seleccionar destinatarios</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>
        <div className="px-5 pt-3 flex gap-2 text-xs">
          {(['usuario', 'empresa'] as const).map((k) => (
            <button key={k} onClick={() => setTab(k)} className={cx('px-3 py-1 rounded-full border font-semibold', tab === k ? 'bg-slate-900 text-white' : 'hover:bg-slate-50')}>{k === 'usuario' ? 'Usuario' : 'Empresa'}</button>
          ))}
          <input className={inputCls + ' !py-1 ml-auto !w-56'} placeholder="Buscar nombre, empresa o correo" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex-1 overflow-auto px-5 py-2 text-sm">
          {tab === 'usuario' ? (
            shown.length ? shown.map((r) => (
              <label key={r.email} className="flex items-center gap-2 py-1.5 border-b border-slate-100 cursor-pointer">
                <input type="checkbox" checked={has(r.email)} onChange={() => toggle(r)} />
                <Avatar label={r.name} />
                <span className="font-semibold text-slate-800">{r.name}</span>
                <span className="text-slate-400 text-xs truncate">{r.email}</span>
                {r.company && <span className="ml-auto text-[10px] bg-slate-100 rounded px-1.5">{r.company}</span>}
              </label>
            )) : <p className="text-xs text-slate-400 py-4 text-center">No hay integrantes con correo. Agrega correos a mano abajo.</p>
          ) : (
            companies.map((c) => {
              const of = list.filter((r) => r.company === c);
              const all = of.every((r) => has(r.email));
              return (
                <label key={c} className="flex items-center gap-2 py-1.5 border-b border-slate-100 cursor-pointer">
                  <input type="checkbox" checked={all} onChange={() => setSel(all ? sel.filter((x) => x.company !== c) : [...sel, ...of.filter((r) => !has(r.email))])} />
                  <span className="font-semibold">{c}</span>
                  <span className="text-xs text-slate-400">{of.length} integrante(s)</span>
                </label>
              );
            })
          )}
          {sel.filter((r) => !r.member_id).length > 0 && (
            <div className="mt-3">
              <div className="text-xs font-bold text-slate-500 uppercase mb-1">Agregados a mano</div>
              {sel.filter((r) => !r.member_id).map((r) => (
                <div key={r.email} className="flex items-center gap-2 py-1 text-xs">
                  <Avatar label={r.name} /> <b>{r.name}</b> <span className="text-slate-400">{r.email}</span>
                  {r.company && <span className="text-[10px] bg-slate-100 rounded px-1.5">{r.company}</span>}
                  <button className="ml-auto p-1 hover:text-red-600" onClick={() => toggle(r)}><X className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="px-5 py-3 border-t bg-slate-50">
          <div className="text-xs font-bold text-slate-500 uppercase mb-1">Agregar correo a mano</div>
          <div className="flex gap-2">
            <input className={inputCls + ' !py-1 flex-[2]'} placeholder="correo@empresa.com" value={manual.email} onChange={(e) => setManual({ ...manual, email: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && addManual()} />
            <input className={inputCls + ' !py-1 flex-[2]'} placeholder="Nombre" value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} />
            <input className={inputCls + ' !py-1 flex-1'} placeholder="Empresa" value={manual.company} onChange={(e) => setManual({ ...manual, company: e.target.value })} />
            <Button size="sm" onClick={addManual} disabled={!validEmail}>Agregar</Button>
          </div>
        </div>
        <div className="px-5 py-3 border-t flex items-center">
          <button className="text-sm text-slate-500 hover:underline" onClick={() => setSel([])}>Borrar</button>
          <span className="ml-3 text-xs text-slate-500">{sel.length} seleccionado(s)</span>
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button onClick={() => onSave(sel)} disabled={!sel.length}>Guardar</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ Selector de archivos (OneDrive)
function OneDrivePicker({ root, rootNode, round, selected, onClose, onSave }: { root: any; rootNode?: FsNode | null; round: Round; selected: string[]; onClose: () => void; onSave: (files: FsNode[]) => void }) {
  const [base, setBase] = useState<FsNode | null>(null);
  const [err, setErr] = useState('');
  const [tree, setTree] = useState<Record<string, FsNode[]>>({});
  const [openDirs, setOpenDirs] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState<Map<string, FsNode>>(new Map());
  const [busy, setBusy] = useState(false);
  const [dirFiles, setDirFiles] = useState<Record<string, string[]>>({});
  const preselect = useRef(new Set(selected));
  const [hint, setHint] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        if (rootNode) {
          setBase(rootNode);
          const t: Record<string, FsNode[]> = {};
          const fill = (n: FsNode) => { if (n.children) { t[n.path] = n.children; n.children.forEach(fill); } };
          fill(rootNode);
          setTree(t);
          setOpenDirs(new Set([rootNode.path]));
          const all = await walkFiles(rootNode);
          setSel(new Map(all.filter((f) => preselect.current.has(f.path)).map((f) => [f.path, f])));
          return;
        }
        if (!(await ensurePermission(root, false))) return setErr('No se concedió permiso para leer la carpeta de OneDrive.');
        const folder = roundFolderName(round);
        let h: any;
        try {
          h = await (await root.getDirectoryHandle('RONDAS')).getDirectoryHandle(folder);
        } catch {
          return setErr(`No existe la carpeta de esta ronda en OneDrive: ${root.name}\\RONDAS\\${folder}. Guarda la ronda en OneDrive desde «Rondas» o copia ahí los archivos.`);
        }
        const node: FsNode = { name: folder, path: `RONDAS/${folder}`, kind: 'directory', handle: h };
        const kids = await readDir(h, node.path);
        setBase(node);
        setTree({ [node.path]: kids });
        setOpenDirs(new Set([node.path]));
        // archivos ya elegidos
        if (preselect.current.size) {
          const all = await walkFiles({ ...node, children: kids });
          setSel(new Map(all.filter((f) => preselect.current.has(f.path)).map((f) => [f.path, f])));
        }
      } catch (e: any) {
        setErr(e?.message ?? String(e));
      }
    })();
  }, []);

  const expand = async (n: FsNode) => {
    const s = new Set(openDirs);
    if (s.has(n.path)) s.delete(n.path);
    else {
      s.add(n.path);
      if (!tree[n.path]) {
        const kids = n.children ?? (await readDir(n.handle, n.path));
        setTree((t) => ({ ...t, [n.path]: kids }));
      }
    }
    setOpenDirs(s);
  };

  const filesUnder = async (n: FsNode) => walkFiles({ ...n, children: tree[n.path] });
  const state = (n: FsNode): 'all' | 'some' | 'none' => {
    if (n.kind === 'file') return sel.has(n.path) ? 'all' : 'none';
    const pre = n.path + '/';
    const any = [...sel.keys()].some((p) => p.startsWith(pre));
    if (!any) return 'none';
    const kids = tree[n.path];
    if (!kids) {
      const fs = dirFiles[n.path];
      return fs && fs.length && fs.every((p) => sel.has(p)) ? 'all' : 'some';
    }
    return kids.length && kids.every((k) => state(k) === 'all') ? 'all' : 'some';
  };
  const toggle = async (n: FsNode) => {
    setBusy(true);
    try {
      const fs = await filesUnder(n);
      if (n.kind === 'directory') setDirFiles((d) => ({ ...d, [n.path]: fs.map((f) => f.path) }));
      const m = new Map(sel);
      const on = state(n) !== 'all';
      fs.forEach((f) => (on ? m.set(f.path, f) : m.delete(f.path)));
      setSel(m);
    } finally {
      setBusy(false);
    }
  };

  const Row = ({ n, depth }: { n: FsNode; depth: number }) => {
    const st = state(n);
    const isOpen = openDirs.has(n.path);
    return (
      <>
        <div className="flex items-center gap-1.5 py-1 hover:bg-slate-50 rounded" style={{ paddingLeft: depth * 18 }}>
          {n.kind === 'directory' ? (
            <button onClick={() => expand(n)} className="p-0.5">{isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</button>
          ) : (
            <span className="w-5" />
          )}
          <input type="checkbox" checked={st === 'all'} ref={(el) => { if (el) el.indeterminate = st === 'some'; }} onChange={() => toggle(n)} />
          {n.kind === 'directory' ? <Folder className="w-4 h-4 text-amber-500" /> : <FileText className="w-4 h-4 text-slate-400" />}
          <span className={cx('truncate', n.kind === 'directory' && 'font-medium')}>{n.name}</span>
          {n.kind === 'file' && <span className={cx('ml-auto text-[11px] pr-2', (n.size ?? 0) > MAX_FILE ? 'text-red-600 font-semibold' : 'text-slate-400')}>{fmtSize(n.size ?? 0)}</span>}
        </div>
        {n.kind === 'directory' && isOpen && (tree[n.path] ?? []).map((k) => <Row key={k.path} n={k} depth={depth + 1} />)}
      </>
    );
  };

  return (
    <div className="fixed inset-0 z-[260] bg-slate-900/40 flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3 border-b">
          <h3 className="font-bold text-slate-800 text-lg">Seleccionar archivos · R{round.number}</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-slate-100"><X className="w-4 h-4" /></button>
        </div>
        {hint && (
          <div className="mx-5 mt-3 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2 text-xs text-blue-900 flex gap-2">
            <span>Marca una carpeta para incluir todos sus archivos, o abre la carpeta y marca archivos sueltos. Los archivos se toman de tu carpeta de OneDrive.</span>
            <button onClick={() => setHint(false)} className="shrink-0"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}
        <div className="flex-1 overflow-auto px-5 py-3 text-sm min-h-[260px]">
          {err ? (
            <p className="text-amber-700 text-xs">{err}</p>
          ) : !base ? (
            <div className="flex justify-center p-8 text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
          ) : (
            <Row n={base} depth={0} />
          )}
        </div>
        <div className="px-5 py-3 border-t flex items-center gap-2">
          <button className="text-sm text-blue-700 hover:underline" onClick={() => setSel(new Map())}>Borrar todo</button>
          <span className="text-xs text-slate-500">{sel.size} archivo(s) · {fmtSize([...sel.values()].reduce((a, f) => a + (f.size ?? 0), 0))}</span>
          {busy && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button onClick={() => onSave([...sel.values()].sort((a, b) => a.path.localeCompare(b.path, 'es', { numeric: true })))}>Seleccionar archivos</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ Detalle
function TransmittalDetail({ t, events, myEmail, onClose }: { t: Transmittal; events: TEvent[]; myEmail: string; onClose: () => void }) {
  const { project, rounds, toast } = useProject();
  const round = rounds.find((r) => r.id === t.round_id);
  useEffect(() => {
    logView(t, myEmail).catch(() => undefined);
  }, [t.id]);
  const last = (email: string, kind: 'view' | 'download') => {
    const e = events.filter((x) => x.email === email.toLowerCase() && x.kind === kind);
    return e.length ? new Date(e[e.length - 1].created_at).toLocaleString('es-MX') : '';
  };
  return (
    <Modal title={`${tCode(t.number)} · ${t.title}`} onClose={onClose} wide>
      <div className="flex flex-col gap-4 text-sm">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <div><div className="text-slate-400 uppercase font-bold">Estado</div>{t.status === 'anulado' ? 'Anulado' : 'Enviado'}</div>
          <div><div className="text-slate-400 uppercase font-bold">Ronda</div>{round ? `R${round.number} · ${round.name}` : '—'}</div>
          <div><div className="text-slate-400 uppercase font-bold">Enviado por</div>{t.sender_name} {t.sender_company && `· ${t.sender_company}`}</div>
          <div><div className="text-slate-400 uppercase font-bold">Fecha</div>{new Date(t.created_at).toLocaleString('es-MX')}</div>
        </div>
        {t.message && <div className="bg-slate-50 border rounded-lg p-3 whitespace-pre-wrap">{t.message}</div>}

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={async () => { await navigator.clipboard.writeText(publicLink(t)); toast.ok('Enlace copiado.'); }}><Copy className="w-4 h-4" /> Copiar enlace</Button>
          <Button size="sm" variant="outline" onClick={() => openMail(t, project.name)}><Mail className="w-4 h-4" /> Enviar por correo</Button>
          <Button size="sm" variant="outline" onClick={() => downloadTransmittalPdf(t, { projectName: project.name, projectCode: project.code, roundLabel: round ? `R${round.number} · ${round.name}` : '', events })}><FileDown className="w-4 h-4" /> Descargar PDF</Button>
          <span className="text-[11px] text-slate-500 self-center">El enlace sirve a cualquier destinatario aunque no tenga cuenta: se le pide confirmar su correo.</span>
        </div>

        <div>
          <div className="text-xs font-bold text-slate-500 uppercase mb-1">Destinatarios ({t.recipients.length})</div>
          <table className="w-full text-xs border rounded-lg">
            <thead className="bg-slate-50 text-left text-slate-500"><tr><th className="p-2">Nombre</th><th>Correo</th><th>Empresa</th><th>Visto</th><th>Descargado</th></tr></thead>
            <tbody>
              {t.recipients.map((r) => (
                <tr key={r.email} className="border-t">
                  <td className="p-2 font-semibold flex items-center gap-1.5"><Avatar label={r.name || r.email} />{r.name}</td>
                  <td>{r.email}</td>
                  <td>{r.company || '—'}</td>
                  <td>{last(r.email, 'view') || <span className="text-slate-400">—</span>}</td>
                  <td>{last(r.email, 'download') || <span className="text-slate-400">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <div className="text-xs font-bold text-slate-500 uppercase mb-1">Archivos ({t.files.length}) · {fmtSize(t.files.reduce((a, f) => a + f.size, 0))}</div>
          <table className="w-full text-xs border rounded-lg">
            <thead className="bg-slate-50 text-left text-slate-500"><tr><th className="p-2">Nombre</th><th>Ruta en OneDrive</th><th>Tamaño</th><th>Modificado</th><th /></tr></thead>
            <tbody>
              {t.files.map((f) => (
                <tr key={f.path} className="border-t">
                  <td className="p-2 font-semibold">{f.name}</td>
                  <td className="text-slate-500 max-w-[320px] truncate" title={f.path}>{f.path}</td>
                  <td>{fmtSize(f.size)}</td>
                  <td>{f.modified ? new Date(f.modified).toLocaleDateString('es-MX') : ''}</td>
                  <td className="pr-2">
                    {t.status !== 'anulado' && f.storage_path && (
                      <button className="p-1 rounded hover:bg-slate-100" title="Descargar" onClick={() => downloadTransmittalFile(t, f, myEmail).catch(toast.err)}><Download className="w-4 h-4" /></button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
