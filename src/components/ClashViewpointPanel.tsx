import React, { useState, useEffect } from 'react';
import { ClashResult, ClashStatus } from '../types';
import { generateClashSnapshotSvg } from '../utils/imageMatcher';
import {
  Camera,
  Maximize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Download,
  FolderOpen,
  CheckCircle2,
  Layers,
  Sparkles,
  ExternalLink,
  Box,
  Image as ImageIcon,
  AlertTriangle
} from 'lucide-react';

interface ClashViewpointPanelProps {
  clash: ClashResult | null;
  statusColors?: Record<ClashStatus, { bg: string; text: string; hex: string; dot: string }>;
  onOpenVolumeModal?: () => void;
  onOpen3DModal?: () => void;
  onOpenFolderUpload?: () => void;
  onOpenFolderSelect?: () => void;
  linkedImagesCount?: number;
  totalClashesCount?: number;
  /** Oculta el nombre del archivo de imagen y «Vincular Carpeta» (vista dividida). */
  hideSource?: boolean;
}

const DEFAULT_STATUS_COLORS: Record<ClashStatus, { bg: string; text: string; hex: string; dot: string }> = {
  new: { bg: 'bg-red-600', text: 'text-white', hex: '#dc2626', dot: 'bg-red-500' },
  active: { bg: 'bg-sky-600', text: 'text-white', hex: '#0284c7', dot: 'bg-sky-500' },
  reviewed: { bg: 'bg-amber-500', text: 'text-slate-900', hex: '#f59e0b', dot: 'bg-amber-400' },
  approved: { bg: 'bg-emerald-600', text: 'text-white', hex: '#16a34a', dot: 'bg-emerald-500' },
  resolved: { bg: 'bg-slate-600', text: 'text-white', hex: '#64748b', dot: 'bg-slate-400' },
};

export const ClashViewpointPanel: React.FC<ClashViewpointPanelProps> = ({
  clash,
  statusColors = DEFAULT_STATUS_COLORS,
  onOpenVolumeModal,
  onOpen3DModal,
  onOpenFolderUpload,
  onOpenFolderSelect,
  linkedImagesCount = 0,
  totalClashesCount = 0,
  hideSource = false,
}) => {
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [imgSrc, setImgSrc] = useState<string>('');
  const [hasImgError, setHasImgError] = useState<boolean>(false);

  // Automatically reset zoom, pan, and resolve image whenever selected clash changes
  useEffect(() => {
    setZoomLevel(1);
    setPan({ x: 0, y: 0 });
    setHasImgError(false);

    if (clash) {
      if (clash.imageUrl) {
        setImgSrc(clash.imageUrl);
      } else {
        // Generate synthetic viewpoint SVG snapshot on the fly
        const fallbackSvg = generateClashSnapshotSvg(clash);
        setImgSrc(fallbackSvg);
      }
    } else {
      setImgSrc('');
    }
  }, [clash?.id, clash?.imageUrl]);

  const handleOpen3D = onOpenVolumeModal || onOpen3DModal || (() => {});
  const handleOpenFolder = onOpenFolderUpload || onOpenFolderSelect;

  if (!clash) {
    return (
      <div className="w-full h-full min-h-[360px] bg-slate-900 rounded-lg border border-slate-700 flex flex-col items-center justify-center text-slate-400 p-6 text-center">
        <Camera className="w-12 h-12 text-slate-600 mb-3 animate-pulse" />
        <p className="text-sm font-semibold text-slate-300">Ninguna interferencia seleccionada</p>
        <p className="text-xs text-slate-500 mt-1 max-w-xs">
          Selecciona una fila en la tabla de conflictos para visualizar la imagen del punto de vista.
        </p>
      </div>
    );
  }

  const effectiveStatusColors = statusColors || DEFAULT_STATUS_COLORS;
  const statusConfig = (clash.status && effectiveStatusColors[clash.status]) || {
    bg: 'bg-red-600',
    text: 'text-white',
    hex: '#ef4444',
    dot: 'bg-red-500',
  };

  const handleZoomIn = () => setZoomLevel((z) => Math.min(3.5, z + 0.3));
  const handleZoomOut = () => setZoomLevel((z) => Math.max(0.6, z - 0.3));
  const handleResetZoom = () => {
    setZoomLevel(1);
    setPan({ x: 0, y: 0 });
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoomLevel <= 1) return;
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPan({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y,
    });
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleDownloadImage = () => {
    const downloadUrl = imgSrc || clash.imageUrl;
    if (!downloadUrl) return;
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = clash.imageName || `${clash.name}_snapshot.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleImageError = () => {
    if (!hasImgError && clash) {
      setHasImgError(true);
      const fallbackSvg = generateClashSnapshotSvg(clash);
      setImgSrc(fallbackSvg);
    }
  };

  const currentDisplaySrc = imgSrc || clash.imageUrl || generateClashSnapshotSvg(clash);

  return (
    <div
      id="clash-viewpoint-panel"
      className="w-full h-full min-h-[420px] bg-[#1e293b] rounded-lg border border-slate-700 shadow-xs flex flex-col overflow-hidden select-none"
    >
      {/* Panel Top Header Bar */}
      <div className="px-3.5 py-2.5 bg-slate-900/95 border-b border-slate-700/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 font-bold text-white uppercase text-[11px] tracking-wider shrink-0">
            <Camera className="w-3.5 h-3.5 text-blue-400" />
            <span>Punto de Vista / Viewpoint</span>
          </div>

          <span className="text-slate-600">|</span>

          {/* Clash Name & Status Pill */}
          <div className="flex items-center gap-1.5 truncate">
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${statusConfig.bg} ${statusConfig.text}`}
            >
              {clash.status}
            </span>
            <span className="font-semibold text-white text-xs truncate">{clash.name}</span>
          </div>
        </div>

        {/* Source Badge & Image Count */}
        {!hideSource && (
        <div className="flex items-center gap-2 shrink-0">
          {clash.hasCustomImage && !hasImgError ? (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-600/60 text-emerald-300 text-[10px] font-mono font-medium"
              title={`Vinculado por archivo: ${clash.imageName || clash.href || 'N/A'}`}
            >
              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
              <span>{clash.imageName || 'Archivo Local'}</span>
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-950/80 border border-blue-600/50 text-blue-300 text-[10px] font-mono font-medium"
              title={`Snapshot Navisworks generado con: name="${clash.name}", guid="${clash.guid}"`}
            >
              <ImageIcon className="w-3 h-3 text-blue-400" />
              <span>{clash.imageName || 'Snapshot Navisworks'}</span>
            </span>
          )}

          {handleOpenFolder && (
            <button
              onClick={handleOpenFolder}
              className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 hover:text-white text-[11px] font-medium transition"
              title="Cargar carpeta raíz con imágenes (.jpg/.png) para vincular con el test"
            >
              <FolderOpen className="w-3 h-3 text-amber-400" />
              <span className="hidden sm:inline">Vincular Carpeta</span>
            </button>
          )}
        </div>
        )}
      </div>

      {/* Main Image Viewport with Pan & Zoom */}
      <div
        className={`relative w-full flex-1 min-h-[300px] bg-slate-950 overflow-hidden flex items-center justify-center ${
          zoomLevel > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
        }`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        {/* The Viewpoint Image */}
        {currentDisplaySrc ? (
          <img
            key={currentDisplaySrc}
            src={currentDisplaySrc}
            alt={`Viewpoint ${clash.name}`}
            onError={handleImageError}
            className="w-full h-full object-contain transition-transform duration-75 select-none pointer-events-none"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoomLevel})`,
              transformOrigin: 'center center',
            }}
            draggable={false}
          />
        ) : (
          <div className="text-slate-500 text-xs flex items-center gap-2">
            <Camera className="w-4 h-4 text-slate-600" />
            <span>Generando vista previa de interferencia...</span>
          </div>
        )}

        {/* Viewport Floating Controls Toolbar */}
        <div className="absolute top-2.5 right-2.5 z-10 flex flex-col gap-1 bg-slate-900/90 backdrop-blur-md p-1 rounded border border-slate-700 shadow-md text-slate-300">
          <button
            onClick={handleZoomIn}
            className="p-1.5 hover:bg-slate-700 rounded text-slate-300 hover:text-white transition"
            title="Acercar (Zoom In)"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleZoomOut}
            className="p-1.5 hover:bg-slate-700 rounded text-slate-300 hover:text-white transition"
            title="Alejar (Zoom Out)"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleResetZoom}
            className="p-1.5 hover:bg-slate-700 rounded text-slate-300 hover:text-white transition"
            title="Restablecer Vista"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <div className="w-full h-px bg-slate-700 my-0.5" />
          <button
            onClick={handleDownloadImage}
            className="p-1.5 hover:bg-slate-700 rounded text-slate-300 hover:text-white transition"
            title="Descargar imagen del punto de vista"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Zoom Indicator pill */}
        {zoomLevel !== 1 && (
          <div className="absolute bottom-2.5 left-2.5 z-10 bg-slate-900/85 backdrop-blur-sm border border-slate-700 px-2 py-0.5 rounded text-[10px] font-mono text-slate-300">
            Zoom: {Math.round(zoomLevel * 100)}%
          </div>
        )}

        {/* HUD Quick Info Overlay */}
        <div className="absolute bottom-2.5 right-2.5 z-10 bg-slate-900/90 backdrop-blur-md border border-slate-700/80 px-2.5 py-1 rounded flex items-center gap-2 text-[10px] text-slate-300">
          <span className="text-slate-400">Grid:</span>
          <span className="font-semibold text-white">{clash.gridLocation || 'N/A'}</span>
          <span className="text-slate-600">•</span>
          <span className="text-slate-400">Dist:</span>
          <span className="font-mono text-amber-400 font-bold">
            {clash.distance !== undefined ? `${clash.distance.toFixed(3)}m` : '0.000m'}
          </span>
        </div>
      </div>

      {/* Panel Bottom Details Strip */}
      <div className="p-2.5 bg-slate-900/95 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 shrink-0">
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-red-500"></span>
            <span className="text-slate-400">Item 1:</span>
            <span className="text-slate-200 font-medium truncate max-w-[130px] sm:max-w-[180px]">
              {clash.item1?.itemName || clash.item1?.layer || 'Elemento 1'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span className="text-slate-400">Item 2:</span>
            <span className="text-slate-200 font-medium truncate max-w-[130px] sm:max-w-[180px]">
              {clash.item2?.itemName || clash.item2?.layer || 'Elemento 2'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
