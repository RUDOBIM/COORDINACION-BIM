import React, { useEffect, useState } from 'react';
import { useProject } from './ProjectShell';
import { archiveSupported, ensurePermission, getLinkedFolder, linkFolder, unlinkFolder } from './archive';
import { updateProject } from './api';
import { Button } from './ui';
import { Cloud, CloudOff, FolderSync, Link2Off } from 'lucide-react';

/** Estado de la carpeta de OneDrive vinculada en este navegador. */
export function useArchive() {
  const { project } = useProject();
  const [handle, setHandle] = useState<any>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    getLinkedFolder(project.id).then((h) => {
      setHandle(h);
      setReady(true);
    });
  }, [project.id]);
  return { handle, setHandle, ready, supported: archiveSupported() };
}

export function ArchiveCard({ archive, compact }: { archive: ReturnType<typeof useArchive>; compact?: boolean }) {
  const { project, setProject, canCoordinate, toast } = useProject();
  const [busy, setBusy] = useState(false);

  if (!archive.supported)
    return (
      <div className="flex items-center gap-2 text-xs text-slate-500 bg-slate-50 border rounded-lg px-3 py-2">
        <CloudOff className="w-4 h-4" /> Para vincular la carpeta de OneDrive abre la plataforma en Edge o Chrome de escritorio.
      </div>
    );

  const link = async () => {
    setBusy(true);
    try {
      const h = await linkFolder(project.id);
      await ensurePermission(h, true);
      archive.setHandle(h);
      if (canCoordinate && project.archive_folder !== h.name) {
        await updateProject(project.id, { archive_folder: h.name } as any).catch(() => undefined);
        setProject({ ...project, archive_folder: h.name });
      }
      toast.ok(`Carpeta «${h.name}» vinculada. Las rondas se guardarán en ${h.name}\\RONDAS.`);
    } catch (e: any) {
      if (e?.name !== 'AbortError') toast.err(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs ${archive.handle ? 'bg-sky-50 border-sky-200' : 'bg-white border-dashed border-slate-300'}`}>
      <Cloud className={`w-4 h-4 ${archive.handle ? 'text-sky-600' : 'text-slate-400'}`} />
      {archive.handle ? (
        <span className="text-slate-700">
          Carpeta OneDrive: <b>{archive.handle.name}</b>
          {!compact && <span className="text-slate-500"> · las rondas se archivan en {archive.handle.name}\RONDAS\fecha_R##_nombre</span>}
        </span>
      ) : (
        <span className="text-slate-600">
          {project.archive_folder ? (
            <>Carpeta del proyecto: <b>{project.archive_folder}</b> — no vinculada en este equipo.</>
          ) : (
            <>Sin carpeta de OneDrive vinculada.</>
          )}
        </span>
      )}
      <div className="ml-auto flex gap-1">
        <Button size="sm" variant="outline" loading={busy} onClick={link}>
          <FolderSync className="w-3.5 h-3.5" /> {archive.handle ? 'Cambiar' : 'Vincular carpeta'}
        </Button>
        {archive.handle && (
          <Button
            size="sm"
            variant="ghost"
            title="Desvincular en este equipo (no borra archivos)"
            onClick={async () => {
              await unlinkFolder(project.id);
              archive.setHandle(null);
            }}
          >
            <Link2Off className="w-3.5 h-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}
