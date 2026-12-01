import { pickSaveFile } from '../lib/saveFile';
import React, { useRef, useState, useEffect } from 'react';
import { ClashResult, ClashStatus } from '../types';
import { X, ZoomIn, ZoomOut, Rotate3d, Download, Layers, ShieldCheck, Box, Info, Star, Loader2, MessageSquare } from 'lucide-react';
import { AnnotationForm, AnnotationLayer, AnnotationToolbar, ANN_STATUS, drawAnnotations, type AnnStatus, type AnnTool, type Annotation } from './AnnotationLayer';

interface ClashVolume3DModalProps {
  clash: ClashResult;
  onClose: () => void;
  statusColors: Record<ClashStatus, { bg: string; text: string; hex: string; dot: string }>;
  /** Vista con la geometría real de los modelos cargados (si existe); recibe una referencia para la captura */
  renderRealGeometry?: (snapRef: React.MutableRefObject<((o?: { blob?: boolean; w?: number; h?: number }) => any) | undefined>) => React.ReactNode | null;
  /** nombre para las anotaciones */
  authorName?: string;
  /** guarda el snapshot anotado como «Extraordinario» (plataforma) */
  onSaveExtraordinary?: (p: { image: Blob; annotations: Annotation[]; fileHandle?: any }) => Promise<string | void>;
  /** guarda/recupera la revisión (anotaciones + vista) del clash */
  reviewStore?: { load: () => Promise<ReviewData | null>; save: (r: ReviewData) => Promise<void> };
}
export type ReviewData = { annotations: Annotation[]; camera: { p: [number, number, number]; t: [number, number, number] } | null; updated_by_name?: string | null; updated_at?: string };

export const ClashVolume3DModal: React.FC<ClashVolume3DModalProps> = ({
  clash,
  onClose,
  statusColors,
  renderRealGeometry,
  authorName,
  onSaveExtraordinary,
  reviewStore,
}) => {
  const realSnap = useRef<((o?: { blob?: boolean; w?: number; h?: number }) => any) | undefined>(undefined);
  // ---- anotaciones
  const viewportRef = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<AnnTool>('select');
  const [annStatus, setAnnStatus] = useState<AnnStatus>('corregir');
  const [annWidth, setAnnWidth] = useState(3);
  const [anns, setAnns] = useState<Annotation[]>([]);
  const [pending, setPending] = useState<Omit<Annotation, 'id' | 'n' | 'author' | 'comment' | 'created_at'> | null>(null);
  const [hl, setHl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const lastAuthor = useRef(authorName || '');
  // ---- revisión persistente (se conserva al cerrar y volver a abrir el visor)
  const cam = useRef<ReviewData['camera']>(null);
  const [revLoaded, setRevLoaded] = useState(!reviewStore);
  const [revState, setRevState] = useState<'' | 'guardando' | 'guardada' | 'error'>('');
  const [revInfo, setRevInfo] = useState<string>('');
  const getView = () => ((realSnap.current as any)?.getView?.() ?? null) as ReviewData['camera'];
  const goToReviewView = () => {
    const c = cam.current;
    if (c && (realSnap.current as any)?.setView) (realSnap.current as any).setView(c);
  };
  useEffect(() => {
    if (!reviewStore) return;
    let alive = true;
    reviewStore
      .load()
      .then((r) => {
        if (!alive) return;
        if (r) {
          setAnns(r.annotations || []);
          cam.current = r.camera ?? null;
          if (r.updated_by_name) setRevInfo(`${r.updated_by_name}${r.updated_at ? ' · ' + new Date(r.updated_at).toLocaleString() : ''}`);
          // espera a que el visor real esté listo para poner la vista de la revisión
          let tries = 0;
          const t = setInterval(() => {
            if ((realSnap.current as any)?.setView || ++tries > 40) {
              clearInterval(t);
              goToReviewView();
            }
          }, 100);
        }
      })
      .catch(() => {})
      .finally(() => alive && setRevLoaded(true));
    return () => {
      alive = false;
    };
  }, []);
  const firstSave = useRef(true);
  useEffect(() => {
    if (!reviewStore || !revLoaded) return;
    if (firstSave.current) {
      firstSave.current = false;
      return;
    }
    setRevState('guardando');
    const t = setTimeout(() => {
      reviewStore
        .save({ annotations: anns, camera: anns.length ? cam.current : null })
        .then(() => setRevState('guardada'))
        .catch(() => setRevState('error'));
    }, 500);
    return () => clearTimeout(t);
  }, [anns, revLoaded]);

  /** imagen de la vista actual + anotaciones */
  const composite = async (): Promise<Blob> => {
    const el = viewportRef.current!;
    const W = el.clientWidth, H = el.clientHeight, k = 2;
    const cv = document.createElement('canvas');
    cv.width = W * k;
    cv.height = H * k;
    const ctx = cv.getContext('2d')!;
    let base: Blob | null = null;
    if (realView && realSnap.current) base = await realSnap.current({ blob: true, w: W * k, h: H * k });
    else if (canvasRef.current) base = await new Promise<Blob | null>((r) => canvasRef.current!.toBlob(r, 'image/png'));
    if (base) {
      const img = await createImageBitmap(base);
      ctx.drawImage(img, 0, 0, W * k, H * k);
    } else {
      ctx.fillStyle = '#dfe5ec';
      ctx.fillRect(0, 0, W * k, H * k);
    }
    drawAnnotations(ctx, anns, W * k, H * k, k);
    return new Promise((r) => cv.toBlob((b) => r(b!), 'image/png'));
  };

  const saveExtra = async () => {
    if (!onSaveExtraordinary || !anns.length) return;
    // primero se elige carpeta (el navegador exige que sea justo después del clic)
    const fh = await pickSaveFile(`${clash.name.replace(/[^\w.-]+/g, '_')}_extraordinario.png`);
    if (fh === 'cancel') return;
    setSaving(true);
    try {
      const image = await composite();
      const code = await onSaveExtraordinary({ image, annotations: anns, fileHandle: fh || undefined });
      setSaved(code || 'Guardado');
    } finally {
      setSaving(false);
    }
  };
  const realView = renderRealGeometry ? renderRealGeometry(realSnap) : null;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [rotation, setRotation] = useState<{ pitch: number; yaw: number }>({ pitch: 30, yaw: 35 });
  const [zoom, setZoom] = useState<number>(1.2);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showWireframe, setShowWireframe] = useState<boolean>(true);

  // Render 3D Intersecting Solid Volumes (Item 1 Red, Item 2 Green)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    // Viewport background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#1e293b');
    bgGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // 3D Projection helper
    const project = (x: number, y: number, z: number) => {
      const radYaw = (rotation.yaw * Math.PI) / 180;
      const radPitch = (rotation.pitch * Math.PI) / 180;

      // Rotate around Z (Yaw)
      const x1 = x * Math.cos(radYaw) - y * Math.sin(radYaw);
      const y1 = x * Math.sin(radYaw) + y * Math.cos(radYaw);
      const z1 = z;

      // Rotate around X (Pitch)
      const x2 = x1;
      const y2 = y1 * Math.cos(radPitch) - z1 * Math.sin(radPitch);
      const z2 = y1 * Math.sin(radPitch) + z1 * Math.cos(radPitch);

      const scale = (Math.min(width, height) / 320) * 110 * zoom;
      return {
        x: width / 2 + x2 * scale,
        y: height / 2 - y2 * scale,
        depth: z2,
      };
    };

    // Draw Context Bounding Wireframe (Building room bounds)
    if (showWireframe) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1;

      // 3D Grid lines around collision volume
      const boundSteps = [-1.8, -0.9, 0, 0.9, 1.8];
      boundSteps.forEach((s) => {
        const p1 = project(-1.8, s, -1.2);
        const p2 = project(1.8, s, -1.2);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();

        const p3 = project(s, -1.8, -1.2);
        const p4 = project(s, 1.8, -1.2);
        ctx.beginPath();
        ctx.moveTo(p3.x, p3.y);
        ctx.lineTo(p4.x, p4.y);
        ctx.stroke();
      });

      // Ambient wireframe cage
      const cageCorners = [
        [-1.8, -1.8, -1.2], [1.8, -1.8, -1.2], [1.8, 1.8, -1.2], [-1.8, 1.8, -1.2],
        [-1.8, -1.8, 1.2], [1.8, -1.8, 1.2], [1.8, 1.8, 1.2], [-1.8, 1.8, 1.2]
      ];
      const projCorners = cageCorners.map(c => project(c[0], c[1], c[2]));
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
      
      // Bottom face
      ctx.beginPath();
      ctx.moveTo(projCorners[0].x, projCorners[0].y);
      ctx.lineTo(projCorners[1].x, projCorners[1].y);
      ctx.lineTo(projCorners[2].x, projCorners[2].y);
      ctx.lineTo(projCorners[3].x, projCorners[3].y);
      ctx.closePath();
      ctx.stroke();

      // Top face
      ctx.beginPath();
      ctx.moveTo(projCorners[4].x, projCorners[4].y);
      ctx.lineTo(projCorners[5].x, projCorners[5].y);
      ctx.lineTo(projCorners[6].x, projCorners[6].y);
      ctx.lineTo(projCorners[7].x, projCorners[7].y);
      ctx.closePath();
      ctx.stroke();

      // Vertical pillars
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(projCorners[i].x, projCorners[i].y);
        ctx.lineTo(projCorners[i + 4].x, projCorners[i + 4].y);
        ctx.stroke();
      }
    }

    // Define 3D Faces for Item 1 (Red Volume: Wall / Duct)
    // Box 1: Vertical or Transverse Slab/Wall [-0.3 to 0.3, -1.6 to 1.6, -1.0 to 1.0]
    const item1Vertices = [
      [-0.25, -1.4, -0.9], [0.25, -1.4, -0.9], [0.25, 1.4, -0.9], [-0.25, 1.4, -0.9],
      [-0.25, -1.4, 0.9],  [0.25, -1.4, 0.9],  [0.25, 1.4, 0.9],  [-0.25, 1.4, 0.9]
    ];

    // Item 2 (Green Volume: Penetrating Duct/Pipe)
    // Box 2: Horizontal Rectangular Beam/Duct [-1.6 to 1.6, -0.35 to 0.35, -0.3 to 0.3]
    const item2Vertices = [
      [-1.4, -0.35, -0.3], [1.4, -0.35, -0.3], [1.4, 0.35, -0.3], [-1.4, 0.35, -0.3],
      [-1.4, -0.35, 0.3],  [1.4, -0.35, 0.3],  [1.4, 0.35, 0.3],  [-1.4, 0.35, 0.3]
    ];

    const defineFaces = (verts: number[][], baseColor: string, strokeColor: string, name: string) => {
      const faces = [
        { idx: [0, 1, 2, 3], normal: [0, 0, -1], shade: 0.65 }, // Bottom
        { idx: [4, 5, 6, 7], normal: [0, 0, 1], shade: 1.0 },   // Top
        { idx: [0, 1, 5, 4], normal: [0, -1, 0], shade: 0.8 },  // Front
        { idx: [2, 3, 7, 6], normal: [0, 1, 0], shade: 0.75 },  // Back
        { idx: [0, 3, 7, 4], normal: [-1, 0, 0], shade: 0.85 }, // Left
        { idx: [1, 2, 6, 5], normal: [1, 0, 0], shade: 0.9 },   // Right
      ];

      return faces.map((f) => {
        const poly = f.idx.map((i) => project(verts[i][0], verts[i][1], verts[i][2]));
        const avgZ = (verts[f.idx[0]][2] + verts[f.idx[1]][2] + verts[f.idx[2]][2] + verts[f.idx[3]][2]) / 4;
        const avgX = (verts[f.idx[0]][0] + verts[f.idx[1]][0] + verts[f.idx[2]][0] + verts[f.idx[3]][0]) / 4;
        const avgY = (verts[f.idx[0]][1] + verts[f.idx[1]][1] + verts[f.idx[2]][1] + verts[f.idx[3]][1]) / 4;
        const centerProj = project(avgX, avgY, avgZ);

        return {
          poly,
          depth: centerProj.depth,
          shade: f.shade,
          baseColor,
          strokeColor,
          name,
        };
      });
    };

    const redFaces = defineFaces(item1Vertices, 'rgba(239, 68, 68, 0.82)', '#dc2626', 'Item 1');
    const greenFaces = defineFaces(item2Vertices, 'rgba(34, 197, 94, 0.85)', '#16a34a', 'Item 2');

    // Combine all polygons and render back to front
    const allFaces = [...redFaces, ...greenFaces];
    allFaces.sort((a, b) => a.depth - b.depth);

    allFaces.forEach((f) => {
      ctx.beginPath();
      ctx.moveTo(f.poly[0].x, f.poly[0].y);
      for (let i = 1; i < f.poly.length; i++) {
        ctx.lineTo(f.poly[i].x, f.poly[i].y);
      }
      ctx.closePath();

      // Shaded fill
      ctx.fillStyle = f.baseColor;
      ctx.fill();

      // High contrast edges
      ctx.strokeStyle = f.strokeColor;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Grid mesh line on the face
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo((f.poly[0].x + f.poly[1].x) / 2, (f.poly[0].y + f.poly[1].y) / 2);
      ctx.lineTo((f.poly[2].x + f.poly[3].x) / 2, (f.poly[2].y + f.poly[3].y) / 2);
      ctx.stroke();
    });

    // Draw Clash Contact Zone (Yellow Collision Highlighter)
    const clashZoneP = project(0, 0, 0);
    ctx.beginPath();
    ctx.arc(clashZoneP.x, clashZoneP.y, 14 * zoom, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(234, 179, 8, 0.4)';
    ctx.fill();
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Collision Flash indicator
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(`Δ ${clash.distance.toFixed(3)}m`, clashZoneP.x + 16, clashZoneP.y - 10);

  }, [rotation, zoom, showWireframe, clash]);

  // Mouse drag handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setIsDragging(true);
    setDragStart({ x: e.clientX, y: e.clientY });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    setRotation((prev) => ({
      yaw: (prev.yaw + dx * 0.7) % 360,
      pitch: Math.max(5, Math.min(85, prev.pitch + dy * 0.5)),
    }));
    setDragStart({ x: e.clientX, y: e.clientY });
  };

  const handleMouseUp = () => setIsDragging(false);

  return (
    <div
      id="clash-volume-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        id="clash-volume-modal-content"
        className={`bg-slate-900 border border-slate-700 w-full ${realView || onSaveExtraordinary ? "max-w-6xl" : "max-w-4xl"} rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-950/70">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-sky-500/10 border border-sky-500/30 rounded-lg text-sky-400">
              <Box className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-white tracking-wide">{clash.name}</h2>
                <span
                  className={`px-2 py-0.5 rounded text-xs uppercase font-bold text-white ${statusColors[clash.status]?.bg || 'bg-red-500'}`}
                >
                  {clash.status}
                </span>
                <span className="text-xs font-mono text-amber-400 bg-amber-950/50 border border-amber-800 px-2 py-0.5 rounded">
                  Distance: {clash.distance.toFixed(3)} m
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {clash.testName} • {clash.gridLocation || 'Model 3D Space'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onSaveExtraordinary && (
              <button
                onClick={saveExtra}
                disabled={!anns.length || saving}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-bold rounded-md transition"
                title={anns.length ? 'Guarda el snapshot con anotaciones en Extraordinarios y en la carpeta de la ronda' : 'Agrega al menos una anotación'}
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Star className="w-3.5 h-3.5" />}
                <span>{saved ? `${saved} ✓` : 'Guardar como extraordinario'}</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className={`flex-1 grid grid-cols-1 md:grid-cols-3 ${realView ? "min-h-[560px]" : "min-h-[420px]"} bg-slate-950`}>
          {/* Left / Center 3D Isometric Viewport */}
          <div ref={viewportRef} className="md:col-span-2 relative select-none bg-slate-900 flex items-center justify-center border-r border-slate-800">
            {realView}
            <AnnotationLayer
              tool={tool}
              status={annStatus}
              width={annWidth}
              annotations={anns}
              highlight={hl}
              onShape={(a) => setPending(a)}
            />
            <div className="absolute top-2 left-1/2 -translate-x-1/2 z-10">
              <AnnotationToolbar tool={tool} setTool={setTool} status={annStatus} setStatus={setAnnStatus} width={annWidth} setWidth={setAnnWidth} count={anns.length} onClear={() => confirm('¿Borrar todas las anotaciones?') && setAnns([])} />
            </div>
            {anns.length > 0 && tool === 'select' && (
              <div className="absolute top-14 left-1/2 -translate-x-1/2 z-10 text-[10px] bg-amber-50 text-amber-800 border border-amber-200 rounded px-2 py-0.5">
                Las anotaciones quedan sobre esta vista: si giras el modelo ya no coincidirán.
              </div>
            )}
            {pending && (
              <AnnotationForm
                initialStatus={pending.status}
                initialAuthor={lastAuthor.current}
                onCancel={() => setPending(null)}
                onSave={(v) => {
                  lastAuthor.current = v.author;
                  cam.current = getView() ?? cam.current;
                  setAnns((l) => [...l, { ...pending, status: v.status, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 10), n: (l[l.length - 1]?.n ?? 0) + 1, author: v.author, comment: v.comment, created_at: new Date().toISOString() }]);
                  setPending(null);
                  setSaved(null);
                }}
              />
            )}
            <canvas
              style={realView ? { display: 'none' } : undefined}
              ref={canvasRef}
              className="w-full h-full min-h-[380px] cursor-grab active:cursor-grabbing"
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
            />

            {/* Viewport Floating Controls */}
            {!realView && <div className="absolute bottom-3 left-3 flex items-center gap-2 bg-slate-900/90 backdrop-blur-md px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300">
              <button
                onClick={() => setZoom((z) => Math.min(3.0, z * 1.2))}
                className="p-1 hover:bg-slate-800 rounded"
                title="Zoom In"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                onClick={() => setZoom((z) => Math.max(0.6, z * 0.8))}
                className="p-1 hover:bg-slate-800 rounded"
                title="Zoom Out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <div className="w-px h-3.5 bg-slate-700" />
              <button
                onClick={() => setShowWireframe(!showWireframe)}
                className={`p-1 rounded ${showWireframe ? 'text-sky-400 bg-sky-950' : 'text-slate-400'}`}
                title="Toggle Wireframe Cage"
              >
                <Layers className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  setRotation({ pitch: 30, yaw: 35 });
                  setZoom(1.2);
                }}
                className="p-1 text-slate-400 hover:text-white rounded"
                title="Reset View"
              >
                <Rotate3d className="w-4 h-4" />
              </button>
              <span className="text-[10px] text-slate-500 ml-1">Drag to rotate 3D</span>
            </div>}
          </div>

          {/* Right Info Column: Clash Elements Breakdown */}
          <div className="p-4 flex flex-col gap-3 overflow-y-auto bg-slate-900/50">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-sky-400" />
              Conflict Geometry Overview
            </h3>

            {/* Item 1 Card (Red) */}
            <div className="bg-slate-800/80 border border-red-500/40 rounded-lg p-3 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <span className="w-3 h-3 rounded-full bg-red-500 shadow-sm shadow-red-500/50"></span>
                <span className="text-xs font-bold text-red-400 uppercase">Item 1 (Primary Host)</span>
              </div>
              <div className="text-xs space-y-1.5 text-slate-300">
                <div className="font-semibold text-white truncate">
                  {clash.item1.itemName || clash.item1.layer || 'Structural/Arch Component'}
                </div>
                {clash.item1.elementId && (
                  <div className="flex justify-between font-mono text-[11px]">
                    <span className="text-slate-400">Element ID:</span>
                    <span className="text-sky-300">{clash.item1.elementId}</span>
                  </div>
                )}
                {clash.item1.layer && (
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Layer:</span>
                    <span className="text-slate-200 truncate max-w-[130px]">{clash.item1.layer}</span>
                  </div>
                )}
                {clash.item1.guid && (
                  <div className="text-[10px] text-slate-500 font-mono break-all pt-1 border-t border-slate-700/50">
                    GUID: {clash.item1.guid}
                  </div>
                )}
              </div>
            </div>

            {/* Item 2 Card (Green) */}
            <div className="bg-slate-800/80 border border-emerald-500/40 rounded-lg p-3 shadow-sm">
              <div className="flex items-center gap-2 mb-2">
                <span className="w-3 h-3 rounded-full bg-emerald-500 shadow-sm shadow-emerald-500/50"></span>
                <span className="text-xs font-bold text-emerald-400 uppercase">Item 2 (Penetrating System)</span>
              </div>
              <div className="text-xs space-y-1.5 text-slate-300">
                <div className="font-semibold text-white truncate">
                  {clash.item2.itemName || clash.item2.layer || 'MEP Distribution System'}
                </div>
                {clash.item2.elementId && (
                  <div className="flex justify-between font-mono text-[11px]">
                    <span className="text-slate-400">Element ID:</span>
                    <span className="text-sky-300">{clash.item2.elementId}</span>
                  </div>
                )}
                {clash.item2.layer && (
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">Layer:</span>
                    <span className="text-slate-200 truncate max-w-[130px]">{clash.item2.layer}</span>
                  </div>
                )}
                {clash.item2.guid && (
                  <div className="text-[10px] text-slate-500 font-mono break-all pt-1 border-t border-slate-700/50">
                    GUID: {clash.item2.guid}
                  </div>
                )}
              </div>
            </div>

            {/* Anotaciones */}
            {anns.length > 0 && (
              <div className="bg-white rounded-lg border border-slate-300 overflow-hidden">
                <div className="px-3 py-1.5 text-[10px] uppercase font-bold text-slate-500 border-b flex items-center gap-1.5"><MessageSquare className="w-3 h-3" /> Anotaciones ({anns.length})
                  <span className="ml-auto normal-case font-normal">
                    {revState === 'guardando' ? 'Guardando…' : revState === 'guardada' ? 'Revisión guardada ✓' : revState === 'error' ? <span className="text-red-600">No se pudo guardar</span> : ''}
                  </span>
                  {cam.current && realView && (
                    <button onClick={goToReviewView} className="normal-case font-semibold text-blue-600 hover:underline" title="Regresa la cámara a la vista donde se hicieron las anotaciones">Vista de revisión</button>
                  )}
                </div>
                {revInfo && <div className="px-3 pt-1 text-[10px] text-slate-400">Última revisión: {revInfo}</div>}
                {anns.map((a) => (
                  <div key={a.id} onMouseEnter={() => setHl(a.id)} onMouseLeave={() => setHl(null)} className="flex items-start gap-2 px-3 py-2 border-b last:border-0 hover:bg-slate-50">
                    <span className="w-6 h-6 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0" style={{ background: ANN_STATUS[a.status].color }}>{a.n}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-[10px] text-slate-500 truncate">{clash.name} · {ANN_STATUS[a.status].label}</div>
                      <div className="text-sm font-semibold text-slate-800 break-words">{a.comment || <span className="text-slate-400 italic">Sin comentario</span>}</div>
                      <div className="text-[10px] text-slate-400">{a.author} · {new Date(a.created_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</div>
                    </div>
                    <button onClick={() => setAnns((l) => l.filter((x) => x.id !== a.id))} className="p-1 text-slate-400 hover:text-red-600" title="Quitar"><X className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>
            )}

            {/* Clash Point Coordinates */}
            {clash.clashPoint && (
              <div className="bg-slate-800/50 border border-slate-700 rounded-lg p-2.5 text-xs text-slate-300">
                <div className="text-slate-400 text-[10px] uppercase font-bold mb-1">Clash Coordinates (pos3f)</div>
                <div className="grid grid-cols-3 gap-1 font-mono text-[11px] text-center">
                  <div className="bg-slate-900/80 p-1 rounded border border-slate-700">
                    <span className="text-red-400 block text-[9px]">X</span>
                    {clash.clashPoint.x.toFixed(3)}
                  </div>
                  <div className="bg-slate-900/80 p-1 rounded border border-slate-700">
                    <span className="text-green-400 block text-[9px]">Y</span>
                    {clash.clashPoint.y.toFixed(3)}
                  </div>
                  <div className="bg-slate-900/80 p-1 rounded border border-slate-700">
                    <span className="text-sky-400 block text-[9px]">Z</span>
                    {clash.clashPoint.z.toFixed(3)}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
