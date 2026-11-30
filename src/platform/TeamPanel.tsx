import React, { useState } from 'react';
import { useProject } from './ProjectShell';
import { removeMember, upsertMember, deleteProject } from './api';
import { ROLE_LABEL, type MemberRole } from './types';
import { Button, Card, Field, inputCls } from './ui';
import { ProjectForm } from './ProjectsHome';
import { navigate } from './PlatformApp';
import { Mail, Pencil, Trash2, UserPlus, Users, Settings } from 'lucide-react';

export function TeamPanel() {
  const { project, setProject, members, reloadMembers, role, toast, session } = useProject();
  const isAdmin = role === 'admin';
  const [f, setF] = useState({ email: '', display_name: '', role: 'disciplina' as MemberRole, discipline: '' });
  const [busy, setBusy] = useState(false);
  const [editProject, setEditProject] = useState(false);

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await upsertMember({ project_id: project.id, ...f, discipline: f.discipline || null, display_name: f.display_name || null });
      await reloadMembers();
      toast.ok(`Invitación registrada para ${f.email}. Debe crear su cuenta con ese correo en esta plataforma.`);
      setF({ ...f, email: '', display_name: '' });
    } catch (e) {
      toast.err(e);
    } finally {
      setBusy(false);
    }
  };

  const link = window.location.origin + window.location.pathname;

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 grid lg:grid-cols-3 gap-5">
      <Card className="lg:col-span-2" title="Equipo del proyecto" icon={<Users className="w-4 h-4 text-blue-600" />}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b">
                <th className="py-2">Nombre / correo</th>
                <th>Rol</th>
                <th>Disciplina</th>
                <th>Estado</th>
                {isAdmin && <th />}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className="border-b last:border-0">
                  <td className="py-2">
                    <div className="font-semibold text-slate-800">{m.display_name || m.email.split('@')[0]}</div>
                    <div className="text-xs text-slate-500">{m.email}</div>
                  </td>
                  <td>
                    {isAdmin && m.email !== session.user.email ? (
                      <select
                        className={inputCls + ' !w-auto !py-1 text-xs'}
                        value={m.role}
                        onChange={async (e) => {
                          await upsertMember({ ...m, role: e.target.value as MemberRole });
                          reloadMembers();
                        }}
                      >
                        {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    ) : (
                      <span className="text-xs font-semibold">{ROLE_LABEL[m.role]}</span>
                    )}
                  </td>
                  <td>
                    {isAdmin ? (
                      <select
                        className={inputCls + ' !w-auto !py-1 text-xs'}
                        value={m.discipline ?? ''}
                        onChange={async (e) => {
                          await upsertMember({ ...m, discipline: e.target.value || null });
                          reloadMembers();
                        }}
                      >
                        <option value="">—</option>
                        {project.disciplines.map((d) => <option key={d}>{d}</option>)}
                      </select>
                    ) : (
                      <span className="text-xs">{m.discipline ?? '—'}</span>
                    )}
                  </td>
                  <td>
                    {m.user_id ? (
                      <span className="text-xs font-semibold text-emerald-600">Activo</span>
                    ) : (
                      <span className="text-xs font-semibold text-amber-600">Invitado</span>
                    )}
                  </td>
                  {isAdmin && (
                    <td className="text-right">
                      {m.email !== session.user.email && (
                        <button
                          className="p-1 text-slate-400 hover:text-red-600"
                          title="Quitar del proyecto"
                          onClick={async () => {
                            if (!confirm(`¿Quitar a ${m.email} del proyecto?`)) return;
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
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 text-xs text-slate-500 bg-slate-50 rounded-lg p-3">
          <b>Roles:</b> Administrador (todo, incluido el equipo) · Coordinador BIM (rondas, generar interferencias, modelos) ·
          Disciplina (comentar y actualizar el seguimiento de sus interferencias) · Solo lectura (consulta).
        </div>
      </Card>

      <div className="flex flex-col gap-5">
        {isAdmin && (
          <Card title="Invitar integrante" icon={<UserPlus className="w-4 h-4 text-blue-600" />}>
            <form className="flex flex-col gap-3" onSubmit={invite}>
              <Field label="Correo"><input type="email" required className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
              <Field label="Nombre (opcional)"><input className={inputCls} value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Rol">
                  <select className={inputCls} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as MemberRole })}>
                    {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <Field label="Disciplina">
                  <select className={inputCls} value={f.discipline} onChange={(e) => setF({ ...f, discipline: e.target.value })}>
                    <option value="">—</option>
                    {project.disciplines.map((d) => <option key={d}>{d}</option>)}
                  </select>
                </Field>
              </div>
              <Button loading={busy}><UserPlus className="w-4 h-4" /> Agregar</Button>
              <a
                className="text-xs text-blue-600 flex items-center gap-1"
                href={`mailto:${f.email}?subject=${encodeURIComponent('Invitación a coordinación BIM – ' + project.name)}&body=${encodeURIComponent(
                  `Hola, te agregué al proyecto "${project.name}" en la plataforma de coordinación de BIM Loading.\n\nEntra en ${link} y crea tu cuenta con este correo (${f.email}).`
                )}`}
              >
                <Mail className="w-3.5 h-3.5" /> Preparar correo de invitación
              </a>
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
          {(role === 'admin' || role === 'coordinador') && (
            <div className="flex gap-2 mt-4">
              <Button size="sm" variant="outline" onClick={() => setEditProject(true)}><Pencil className="w-3.5 h-3.5" /> Editar</Button>
              {isAdmin && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    if (prompt(`Para eliminar escribe el nombre del proyecto: ${project.name}`) !== project.name) return;
                    await deleteProject(project.id);
                    navigate({ page: 'home' });
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" /> Eliminar proyecto
                </Button>
              )}
            </div>
          )}
        </Card>
      </div>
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
