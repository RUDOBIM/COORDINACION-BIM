import React, { useEffect, useState } from 'react';
import { useProject } from './ProjectShell';
import { addMember, deleteProject, inviteMember, memberStatus, removeMember, updateMember } from './api';
import { ROLE_LABEL, memberLabel, type Member, type MemberAccess, type MemberRole } from './types';
import { Button, Card, Field, inputCls } from './ui';
import { ProjectForm } from './ProjectsHome';
import { DeleteProjectModal } from './DeleteProjectModal';
import { navigate } from './PlatformApp';
import { Mail, Pencil, Trash2, UserPlus, Users, Settings } from 'lucide-react';

export function TeamPanel() {
  const { project, setProject, members, reloadMembers, rounds, role, toast, session } = useProject();
  const isAdmin = role === 'admin';
  const canManage = role === 'admin' || role === 'operativo';
  const [f, setF] = useState({ email: '', display_name: '', role: 'visualizador' as MemberRole, discipline: '' });
  const [busy, setBusy] = useState(false);
  const [editProject, setEditProject] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [active, setActive] = useState<Set<string>>(new Set());
  useEffect(() => {
    memberStatus(project.id).then(setActive).catch(() => undefined);
  }, [project.id, members]);

  const me = (m: Member) => m.user_id === session.user.id || (!!m.email && m.email === session.user.email?.toLowerCase());

  const save = async (m: Member, patch: Partial<Member>) => {
    try {
      await updateMember(m.id, patch);
      await reloadMembers();
    } catch (e) {
      toast.err(e);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = f.email.trim();
    const name = f.display_name.trim();
    if (!email && !name) return toast.err('Escribe al menos el nombre del integrante.');
    setBusy(true);
    try {
      await addMember({ project_id: project.id, email: email || null, display_name: name || null, role: isAdmin ? f.role : 'visualizador', discipline: f.discipline || null });
      await reloadMembers();
      if (email) {
        try {
          const r = await inviteMember(project.id, email, name);
          toast.ok(r.already ? `${name || email} ya tenía cuenta: verá el proyecto al iniciar sesión.` : `Invitación enviada a ${email}.`);
        } catch (err: any) {
          toast.err(`Se agregó a ${name || email} al equipo, pero no se pudo enviar el correo: ${err.message}. Usa «Preparar correo de invitación».`);
        }
      } else toast.ok(`${name} se agregó al equipo como integrante virtual.`);
      setF({ ...f, email: '', display_name: '' });
    } catch (e) {
      toast.err(e);
    } finally {
      setBusy(false);
    }
  };

  const link = window.location.origin + window.location.pathname;
  const sel = inputCls + ' !w-auto !py-1 text-xs';

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 grid lg:grid-cols-3 gap-5">
      <Card className="lg:col-span-2" title="Equipo del proyecto" icon={<Users className="w-4 h-4 text-blue-600" />}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b">
                {isAdmin && <th className="py-2 pr-2">Acceso</th>}
                <th className="py-2">Nombre / correo</th>
                {isAdmin && <th>Rol</th>}
                <th>Disciplina</th>
                <th>Estado</th>
                {isAdmin && <th />}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const registered = active.has(m.id);
                return (
                  <tr key={m.id} className={`border-b last:border-0 ${m.access === 'sin_acceso' ? 'opacity-60' : ''}`}>
                    {isAdmin && (
                      <td className="py-2 pr-2">
                        <select
                          className={`${sel} ${m.access === 'activo' ? '!text-emerald-700' : '!text-red-600'}`}
                          value={m.access}
                          disabled={me(m)}
                          title={me(m) ? 'No puedes quitarte el acceso a ti mismo' : 'Acceso a la plataforma'}
                          onChange={(e) => save(m, { access: e.target.value as MemberAccess })}
                        >
                          <option value="activo">Activo</option>
                          <option value="sin_acceso">Sin acceso</option>
                        </select>
                      </td>
                    )}
                    <td className="py-2">
                      <div className="font-semibold text-slate-800">{memberLabel(m)}</div>
                      <div className="text-xs text-slate-500">{m.email || <span className="italic">sin correo (virtual)</span>}</div>
                    </td>
                    {isAdmin && (
                      <td>
                        <select className={sel} value={m.role} disabled={me(m)} title={me(m) ? 'No puedes cambiar tu propio rol' : 'Rol en el proyecto'} onChange={(e) => save(m, { role: e.target.value as MemberRole })}>
                          {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                      </td>
                    )}
                    <td>
                      {canManage ? (
                        <select className={sel} value={m.discipline ?? ''} onChange={(e) => save(m, { discipline: e.target.value || null })}>
                          <option value="">—</option>
                          {project.disciplines.map((d) => <option key={d}>{d}</option>)}
                        </select>
                      ) : (
                        <span className="text-xs">{m.discipline ?? '—'}</span>
                      )}
                    </td>
                    <td>
                      {registered ? (
                        <span className="text-xs font-semibold text-emerald-600">Activo</span>
                      ) : (
                        <span className="text-xs font-semibold text-violet-600" title={m.email ? 'Invitación enviada; pasa a Activo cuando la acepte y se registre' : 'Integrante sin cuenta: aparece en asignaciones y reportes'}>
                          Virtual{m.email ? ' · invitado' : ''}
                        </span>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="text-right">
                        {!me(m) && (
                          <button
                            className="p-1 text-slate-400 hover:text-red-600"
                            title="Quitar del proyecto"
                            onClick={async () => {
                              if (!confirm(`¿Quitar a ${memberLabel(m)} del proyecto?`)) return;
                              await removeMember(m.id);
                              reloadMembers();
                            }}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-4 text-xs text-slate-500 bg-slate-50 rounded-lg p-3 flex flex-col gap-1">
          <span><b>Roles:</b> Administrador (acceso total, incluidos Acceso y Rol) · Operativo (edita y agrega integrantes; no cambia Acceso ni Rol) · Visualizador (solo consulta; sin Seguimiento, Reportes ni Equipo).</span>
          <span><b>Estado:</b> Virtual = integrante sin cuenta (aparece en asignaciones y reportes) · Activo = ya aceptó la invitación y se registró.</span>
        </div>
      </Card>

      <div className="flex flex-col gap-5">
        {canManage && (
          <Card title="Agregar integrante" icon={<UserPlus className="w-4 h-4 text-blue-600" />}>
            <form className="flex flex-col gap-3" onSubmit={add}>
              <Field label="Nombre"><input className={inputCls} value={f.display_name} placeholder="Ej. Ing. Juan Pérez" onChange={(e) => setF({ ...f, display_name: e.target.value })} /></Field>
              <Field label="Correo (opcional: si lo escribes se envía la invitación)"><input type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
              <div className={`grid ${isAdmin ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                {isAdmin && (
                  <Field label="Rol">
                    <select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as MemberRole })}>
                      {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </Field>
                )}
                <Field label="Disciplina">
                  <select className={inputCls} value={f.discipline} onChange={(e) => setF({ ...f, discipline: e.target.value })}>
                    <option value="">—</option>
                    {project.disciplines.map((d) => <option key={d}>{d}</option>)}
                  </select>
                </Field>
              </div>
              <Button loading={busy}><UserPlus className="w-4 h-4" /> {f.email.trim() ? 'Agregar e invitar' : 'Agregar al equipo'}</Button>
              {f.email.trim() && (
                <a
                  className="text-xs text-blue-600 flex items-center gap-1"
                  href={`mailto:${f.email}?subject=${encodeURIComponent('Invitación a coordinación BIM – ' + project.name)}&body=${encodeURIComponent(
                    `Hola, te agregué al proyecto "${project.name}" en la plataforma de coordinación de BIM Loading.\n\nEntra en ${link} y crea tu cuenta con este correo (${f.email}).`
                  )}`}
                >
                  <Mail className="w-3.5 h-3.5" /> Preparar correo de invitación (alternativa)
                </a>
              )}
              {!isAdmin && <p className="text-[11px] text-slate-500">Los integrantes que agregues entran como Visualizador; el administrador puede cambiar su rol.</p>}
            </form>
          </Card>
        )}
        <Card title="Proyecto" icon={<Settings className="w-4 h-4 text-blue-600" />}>
          <dl className="text-sm grid grid-cols-3 gap-y-1.5">
            <dt className="text-slate-500">Clave</dt><dd className="col-span-2">{project.code || '—'}</dd>
            <dt className="text-slate-500">Cliente</dt><dd className="col-span-2">{project.client || '—'}</dd>
            <dt className="text-slate-500">Ubicación</dt><dd className="col-span-2">{project.location || '—'}</dd>
            <dt className="text-slate-500">Disciplinas</dt><dd className="col-span-2">{project.disciplines.join(', ')}</dd>
          </dl>
          {canManage && (
            <div className="flex gap-2 mt-4">
              <Button size="sm" variant="outline" onClick={() => setEditProject(true)}><Pencil className="w-3.5 h-3.5" /> Editar</Button>
              {isAdmin && (
                <Button size="sm" variant="danger" onClick={() => setConfirmDelete(true)}>
                  <Trash2 className="w-3.5 h-3.5" /> Eliminar proyecto
                </Button>
              )}
            </div>
          )}
        </Card>
      </div>
      {confirmDelete && isAdmin && (
        <DeleteProjectModal
          project={project}
          roundsCount={rounds.length}
          membersCount={members.length}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await deleteProject(project.id);
            toast.ok(`Proyecto «${project.name}» eliminado.`);
            navigate({ page: 'home' });
          }}
        />
      )}
      {editProject && (
        <ProjectForm
          initial={project}
          onClose={() => setEditProject(false)}
          onSaved={(p) => {
            setProject(p);
            setEditProject(false);
          }}
        />
      )}
    </div>
  );
}
