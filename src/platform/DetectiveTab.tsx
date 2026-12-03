import React, { useEffect, useState } from 'react';
import { useProject } from './ProjectShell';
import { addComment, loadRoundTests, refreshRoundStatusStats, updateClashData, updateComment } from './api';
import { clashMatchKey } from './clashKey';
import { memberLabel } from './types';
import type { ClashTest } from '../types';
import DetectiveWorkspace from '../App';
import { navigate } from './PlatformApp';
import { Empty, inputCls } from './ui';
import { Layers, Loader2 } from 'lucide-react';
import { RoundModelsViewer } from './RoundModelsViewer';
import { ClashRealGeometry } from './ClashRealGeometry';
import { clashGeometry } from './roundModelStore';
import { createExtra, extCode } from './extraordinaries';
import { loadReview, saveReview } from './reviews';

/** arg = "<roundId>" o "<roundId>~<clashId>" */
export function DetectiveTab({ arg }: { arg?: string }) {
  const { project, rounds, members, userName, canEdit, canCoordinate, toast, reloadRounds } = useProject();
  const team = [...new Set(members.map((m) => memberLabel(m)).filter(Boolean))].sort();
  const [roundId, clashId] = (arg ?? '').split('~');
  const round = rounds.find((r) => r.id === roundId) ?? rounds[rounds.length - 1];
  const [tests, setTests] = useState<ClashTest[] | null>(null);
  const [progress, setProgress] = useState('');

  useEffect(() => {
    if (!round) return;
    let alive = true;
    setTests(null);
    setProgress('');
    loadRoundTests(round, (m) => alive && setProgress(m))
      .then((t) => alive && setTests(t))
      .catch(toast.err);
    return () => {
      alive = false;
    };
  }, [round?.id]);

  if (!round)
    return (
      <div className="max-w-3xl mx-auto p-6">
        <div className="bg-white rounded-xl border">
          <Empty icon={<Layers className="w-12 h-12" />} title="No hay rondas cargadas">
            Carga un reporte de Navisworks en «Rondas» o genera interferencias en la web para usar el Clash Detective.
          </Empty>
        </div>
      </div>
    );

  return (
    <div className="flex flex-col">
      <div className="bg-slate-800 text-white px-4 py-2 flex items-center gap-3 text-sm">
        <span className="text-slate-300">Ronda:</span>
        <select
          className={inputCls + ' !w-auto !py-1 !bg-slate-700 !text-white !border-slate-600'}
          value={round.id}
          onChange={(e) => navigate({ page: 'project', id: project.id, tab: 'detective', arg: e.target.value })}
        >
          {[...rounds].reverse().map((r) => (
            <option key={r.id} value={r.id}>
              R{r.number} · {r.name} ({r.stats.total})
            </option>
          ))}
        </select>
        <span className="text-xs text-slate-400 hidden md:inline">
          Los comentarios que agregues se guardan en la plataforma y siguen a la interferencia en rondas futuras.
        </span>
      </div>
      {tests === null ? (
        <div className="p-10 flex items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin" /> Cargando ronda R{round.number}… {progress && <span className="text-slate-400">· {progress}</span>}
        </div>
      ) : (
        <DetectiveWorkspace
          key={round.id}
          initialTests={tests}
          initialSelectedClashId={clashId}
          renderClashGeometry={(clash, snapRef) =>
            clashGeometry(round.id, clash.item1, clash.item2) ? <ClashRealGeometry roundId={round.id} clash={clash} snapRef={snapRef} /> : null
          }
          renderModelsViewer={(p) => (
            <RoundModelsViewer projectId={project.id} roundId={round.id} roundModels={round.models ?? []} {...p} />
          )}
          teamMembers={team}
          authorName={userName}
          reviewStore={{
            load: (clash) => loadReview(project.id, round.id, clashMatchKey(clash)),
            save: async (clash, r) => {
              if (!canEdit) return;
              await saveReview(project.id, round.id, clashMatchKey(clash), r, userName);
            },
          }}
          onSaveExtraordinary={
            canEdit
              ? async (clash, p) => {
                  try {
                    const { extra, savedTo } = await createExtra({ projectId: project.id, round, clash, clashKey: clashMatchKey(clash), image: p.image, annotations: p.annotations, userName, fileHandle: p.fileHandle });
                    toast.ok(
                      `${extCode(extra.number)} guardado en «Extraordinarios». ` +
                        (savedTo === 'carpeta'
                          ? 'Imagen guardada en la carpeta que elegiste.'
                          : savedTo === 'onedrive'
                            ? 'Copia en la carpeta de la ronda (EXTRAORDINARIOS).'
                            : 'Tu navegador no permitió elegir carpeta (el sitio abre sin candado https), así que la imagen se descargó en Descargas.')
                    );
                    return extCode(extra.number);
                  } catch (e) {
                    toast.err(e);
                  }
                }
              : undefined
          }
          canEditFields={canCoordinate}
          canEditComments={canEdit}
          onPersistClashEdit={async (clash, patch) => {
            if (!canCoordinate) return toast.err('Solo un coordinador puede editar estos campos.');
            try {
              await updateClashData(round.id, clashMatchKey(clash), clash.id, patch);
              if (patch.status && patch.status !== clash.status) {
                const TR: Record<string, string> = { new: 'Abierta', active: 'Abierta', reviewed: 'En proceso', resolved: 'Resuelta', approved: 'Validada' };
                const TK: Record<string, string> = { new: 'abierta', active: 'abierta', reviewed: 'en_proceso', resolved: 'resuelta', approved: 'validada' };
                if (TR[clash.status] !== TR[patch.status])
                  await addComment(project.id, clashMatchKey(clash), `Estado de seguimiento: ${TR[clash.status] ?? clash.status} → ${TR[patch.status] ?? patch.status}`, userName, round.number, TK[patch.status]);
                await refreshRoundStatusStats(round);
                reloadRounds();
              }
            } catch (e) {
              toast.err(e);
            }
          }}
          onPersistCommentEdit={async (clash, comment, body) => {
            try {
              if (comment.id.startsWith('db-')) await updateComment(comment.id.slice(3), body);
              else {
                // comentario del XML: se guarda dentro de la interferencia
                const xml = (clash.comments ?? []).filter((c) => !c.id.startsWith('db-')).map((c) => (c.id === comment.id ? { ...c, body } : c));
                await updateClashData(round.id, clashMatchKey(clash), clash.id, { comments: xml });
              }
            } catch (e) {
              toast.err(e);
            }
          }}
          onPersistComment={async (clash, comment) => {
            if (!canEdit) return toast.err('Tu rol es de solo lectura: el comentario no se guardó en la plataforma.');
            try {
              await addComment(project.id, clashMatchKey(clash), comment.body, userName || comment.author, round.number);
            } catch (e) {
              toast.err(e);
            }
          }}
        />
      )}
    </div>
  );
}
