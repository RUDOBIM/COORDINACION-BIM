import React, { useRef, useState, useEffect, useMemo, useCallback } from 'react';
import { ClashResult, ClashStatus } from '../types';
import {
  Rotate3d,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Home,
  Eye,
  Layers,
  Sparkles,
  Compass,
  Crosshair,
  Grid,
  Info,
  LocateFixed,
} from 'lucide-react';

interface PointMapViewer3DProps {
  clashes: ClashResult[];
  selectedClash: ClashResult | null;
  onSelectClash: (clash: ClashResult) => void;
  statusColors: Record<ClashStatus, { bg: string; text: string; hex: string; dot: string }>;
}

export const PointMapViewer3D: React.FC<PointMapViewer3DProps> = ({
  clashes,
  selectedClash,
  onSelectClash,
  statusColors,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // 3D Camera State (Isometric / Perspective orbit)
  const [rotation, setRotation] = useState<{ pitch: number; yaw: number }>({ pitch: 28, yaw: 45 });
  const [zoom, setZoom] = useState<number>(1.0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [hoveredClash, setHoveredClash] = useState<ClashResult | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showWireframe, setShowWireframe] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<'3d' | 'top' | 'front'>('3d');

  // Compute 3D bounding box of all clashes to normalize scale
  const bounds = useMemo(() => {
    if (clashes.length === 0) {
      return { minX: 0, maxX: 40, minY: -35, maxY: 0, minZ: 0, maxZ: 10, centerX: 20, centerY: -17.5, centerZ: 5, size: 40 };
    }
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    clashes.forEach((c) => {
      const p = c.clashPoint || { x: 0, y: 0, z: 0 };
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    });

    // Provide reasonable margins
    minX = Math.min(minX, 0) - 2;
    maxX = Math.max(maxX, 36) + 4;
    minY = Math.min(minY, -32) - 3;
    maxY = Math.max(maxY, 0) + 3;
    minZ = Math.min(minZ, 0) - 1;
    maxZ = Math.max(maxZ, 9) + 2;

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const centerZ = (minZ + maxZ) / 2;
    const size = Math.max(maxX - minX, maxY - minY, (maxZ - minZ) * 2.5);

    return { minX, maxX, minY, maxY, minZ, maxZ, centerX, centerY, centerZ, size };
  }, [clashes]);

  // Project 3D coordinate (x, y, z) into 2D canvas coordinates
  const project3D = useCallback((
    x: number,
    y: number,
    z: number,
    canvasWidth: number,
    canvasHeight: number
  ) => {
    // Center the points relative to bounding box center
    const dx = x - bounds.centerX;
    const dy = y - bounds.centerY;
    const dz = (z - bounds.centerZ) * 1.5; // slight vertical exaggeration for BIM floors

    // Angles in radians
    const radYaw = (rotation.yaw * Math.PI) / 180;
    const radPitch = (rotation.pitch * Math.PI) / 180;

    // Rotate around Z (Yaw)
    const x1 = dx * Math.cos(radYaw) - dy * Math.sin(radYaw);
    const y1 = dx * Math.sin(radYaw) + dy * Math.cos(radYaw);
    const z1 = dz;

    // Rotate around X (Pitch)
    const x2 = x1;
    const y2 = y1 * Math.cos(radPitch) - z1 * Math.sin(radPitch);
    const z2 = y1 * Math.sin(radPitch) + z1 * Math.cos(radPitch);

    // Scale to canvas
    const baseScale = Math.min(canvasWidth, canvasHeight) / (bounds.size * 1.25) * zoom;
    const screenX = canvasWidth / 2 + x2 * baseScale + pan.x;
    const screenY = canvasHeight / 2 - y2 * baseScale + pan.y;

    return { screenX, screenY, depth: z2 };
  }, [bounds, rotation, zoom, pan]);

  // Enfocar baliza de conflicto seleccionado en PointMapViewer3D
  const focusBeacon = useCallback(
    (clash: ClashResult | null) => {
      if (!clash || !clash.clashPoint) return;
      const p = clash.clashPoint;
      const dx = p.x - bounds.centerX;
      const dy = p.y - bounds.centerY;
      const dz = (p.z - bounds.centerZ) * 1.5;

      const radYaw = (rotation.yaw * Math.PI) / 180;
      const radPitch = (rotation.pitch * Math.PI) / 180;

      const x1 = dx * Math.cos(radYaw) - dy * Math.sin(radYaw);
      const y1 = dx * Math.sin(radYaw) + dy * Math.cos(radYaw);
      const z1 = dz;

      const x2 = x1;
      const y2 = y1 * Math.cos(radPitch) - z1 * Math.sin(radPitch);

      const canvas = canvasRef.current;
      if (canvas) {
        const baseScale = (Math.min(canvas.clientWidth, canvas.clientHeight) / (bounds.size * 1.25)) * zoom;
        setPan({
          x: -x2 * baseScale,
          y: y2 * baseScale,
        });
      }
    },
    [bounds, rotation, zoom]
  );

  useEffect(() => {
    if (selectedClash) {
      focusBeacon(selectedClash);
    }
  }, [selectedClash?.id, focusBeacon]);

  // Stored projected screen positions for mouse collision testing
  const projectedPoints = useRef<{ clash: ClashResult; x: number; y: number; r: number }[]>([]);

  // Render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Handle high DPI
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    // 1. Background
    // Clean BIM viewport background matching Autodesk Navisworks / BIMcollab
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#1e293b'); // slate-800
    bgGrad.addColorStop(0.5, '#0f172a'); // slate-900
    bgGrad.addColorStop(1, '#090d16');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // 2. Draw 3D Ground Grid and Building Architectural Skeleton
    if (showGrid) {
      // Ground plane grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.15)';
      ctx.lineWidth = 1;
      const step = 5;
      for (let gx = Math.floor(bounds.minX); gx <= bounds.maxX; gx += step) {
        const p1 = project3D(gx, bounds.minY, bounds.minZ, width, height);
        const p2 = project3D(gx, bounds.maxY, bounds.minZ, width, height);
        ctx.beginPath();
        ctx.moveTo(p1.screenX, p1.screenY);
        ctx.lineTo(p2.screenX, p2.screenY);
        ctx.stroke();
      }
      for (let gy = Math.floor(bounds.minY); gy <= bounds.maxY; gy += step) {
        const p1 = project3D(bounds.minX, gy, bounds.minZ, width, height);
        const p2 = project3D(bounds.maxX, gy, bounds.minZ, width, height);
        ctx.beginPath();
        ctx.moveTo(p1.screenX, p1.screenY);
        ctx.lineTo(p2.screenX, p2.screenY);
        ctx.stroke();
      }
    }

    // 3. Draw Building Wireframe Slabs & Columns (Navisworks structural mock)
    if (showWireframe) {
      const levels = [
        { name: 'S_Planta Baja (Level 00)', z: bounds.minZ + 0.5 },
        { name: 'S_Planta Alta (Level 01)', z: (bounds.minZ + bounds.maxZ) / 2 },
        { name: 'S_Cubierta (Roof)', z: bounds.maxZ - 0.5 },
      ];

      // Draw slabs
      levels.forEach((lvl, idx) => {
        ctx.strokeStyle = idx === 0 ? 'rgba(56, 189, 248, 0.35)' : 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = idx === 0 ? 1.5 : 1;

        const c1 = project3D(bounds.minX + 2, bounds.minY + 2, lvl.z, width, height);
        const c2 = project3D(bounds.maxX - 2, bounds.minY + 2, lvl.z, width, height);
        const c3 = project3D(bounds.maxX - 2, bounds.maxY - 2, lvl.z, width, height);
        const c4 = project3D(bounds.minX + 2, bounds.maxY - 2, lvl.z, width, height);

        ctx.beginPath();
        ctx.moveTo(c1.screenX, c1.screenY);
        ctx.lineTo(c2.screenX, c2.screenY);
        ctx.lineTo(c3.screenX, c3.screenY);
        ctx.lineTo(c4.screenX, c4.screenY);
        ctx.closePath();
        ctx.stroke();

        // Floor slab fill
        ctx.fillStyle = idx === 0 ? 'rgba(56, 189, 248, 0.025)' : 'rgba(255, 255, 255, 0.015)';
        ctx.fill();

        // Level text indicator
        ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
        ctx.font = '10px monospace';
        ctx.fillText(lvl.name, c4.screenX - 8, c4.screenY - 4);
      });

      // Draw structural perimeter grid columns
      const colPoints = [
        { x: bounds.minX + 2, y: bounds.minY + 2 },
        { x: bounds.centerX, y: bounds.minY + 2 },
        { x: bounds.maxX - 2, y: bounds.minY + 2 },
        { x: bounds.minX + 2, y: bounds.centerY },
        { x: bounds.maxX - 2, y: bounds.centerY },
        { x: bounds.minX + 2, y: bounds.maxY - 2 },
        { x: bounds.centerX, y: bounds.maxY - 2 },
        { x: bounds.maxX - 2, y: bounds.maxY - 2 },
      ];

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
      ctx.setLineDash([3, 3]);
      colPoints.forEach((col) => {
        const bottom = project3D(col.x, col.y, bounds.minZ + 0.5, width, height);
        const top = project3D(col.x, col.y, bounds.maxZ - 0.5, width, height);
        ctx.beginPath();
        ctx.moveTo(bottom.screenX, bottom.screenY);
        ctx.lineTo(top.screenX, top.screenY);
        ctx.stroke();
      });
      ctx.setLineDash([]);
    }

    // 4. Project & Sort Clash Points by Depth
    const points: {
      clash: ClashResult;
      screenX: number;
      screenY: number;
      depth: number;
      radius: number;
    }[] = [];

    clashes.forEach((clash) => {
      const p = clash.clashPoint || { x: 0, y: 0, z: 0 };
      const proj = project3D(p.x, p.y, p.z, width, height);
      points.push({
        clash,
        screenX: proj.screenX,
        screenY: proj.screenY,
        depth: proj.depth,
        radius: clash.id === selectedClash?.id ? 8 : 5.5,
      });
    });

    // Sort far to near for correct z-rendering
    points.sort((a, b) => a.depth - b.depth);

    // Save for interaction testing
    projectedPoints.current = points.map((p) => ({
      clash: p.clash,
      x: p.screenX,
      y: p.screenY,
      r: p.radius + 5, // click tolerance
    }));

    // 5. Draw Clash Points (Spheres / Markers)
    points.forEach((p) => {
      const isSelected = selectedClash?.id === p.clash.id;
      const isHovered = hoveredClash?.id === p.clash.id;
      const statusColor = statusColors[p.clash.status]?.hex || '#ef4444';

      // Drop shadow / reflection line to floor
      const floorProj = project3D(
        p.clash.clashPoint?.x || 0,
        p.clash.clashPoint?.y || 0,
        bounds.minZ + 0.5,
        width,
        height
      );
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.screenX, p.screenY);
      ctx.lineTo(floorProj.screenX, floorProj.screenY);
      ctx.stroke();

      // Floor marker dot
      ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      ctx.beginPath();
      ctx.arc(floorProj.screenX, floorProj.screenY, 1.5, 0, Math.PI * 2);
      ctx.fill();

      // Highlight halo if selected or hovered
      if (isSelected || isHovered) {
        ctx.beginPath();
        ctx.arc(p.screenX, p.screenY, p.radius + (isSelected ? 7 : 4), 0, Math.PI * 2);
        ctx.fillStyle = isSelected
          ? 'rgba(255, 255, 255, 0.4)'
          : 'rgba(255, 255, 255, 0.2)';
        ctx.fill();

        ctx.strokeStyle = statusColor;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Point sphere
      ctx.beginPath();
      ctx.arc(p.screenX, p.screenY, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = statusColor;
      ctx.fill();

      // Gloss / 3D highlight
      const grad = ctx.createRadialGradient(
        p.screenX - p.radius * 0.3,
        p.screenY - p.radius * 0.3,
        1,
        p.screenX,
        p.screenY,
        p.radius
      );
      grad.addColorStop(0, 'rgba(255,255,255,0.85)');
      grad.addColorStop(0.3, 'rgba(255,255,255,0.2)');
      grad.addColorStop(1, 'rgba(0,0,0,0.3)');
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = isSelected ? 1.5 : 0.8;
      ctx.stroke();
    });

    // 6. Draw Compass / Coordinate Axes in bottom left
    const axisOrigin = { x: 38, y: height - 38 };
    const axisLen = 22;
    const radYaw = (rotation.yaw * Math.PI) / 180;
    const radPitch = (rotation.pitch * Math.PI) / 180;

    // X Axis (Red)
    const axX = Math.cos(radYaw) * axisLen;
    const axY = -Math.sin(radYaw) * Math.cos(radPitch) * axisLen;
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(axisOrigin.x, axisOrigin.y);
    ctx.lineTo(axisOrigin.x + axX, axisOrigin.y + axY);
    ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.font = 'bold 9px sans-serif';
    ctx.fillText('X', axisOrigin.x + axX + 2, axisOrigin.y + axY + 2);

    // Y Axis (Green)
    const ayX = -Math.sin(radYaw) * axisLen;
    const ayY = -Math.cos(radYaw) * Math.cos(radPitch) * axisLen;
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(axisOrigin.x, axisOrigin.y);
    ctx.lineTo(axisOrigin.x + ayX, axisOrigin.y + ayY);
    ctx.stroke();
    ctx.fillStyle = '#22c55e';
    ctx.fillText('Y', axisOrigin.x + ayX + 2, axisOrigin.y + ayY + 2);

    // Z Axis (Blue)
    const azX = 0;
    const azY = -Math.sin(radPitch) * axisLen * 1.2;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(axisOrigin.x, axisOrigin.y);
    ctx.lineTo(axisOrigin.x + azX, axisOrigin.y + azY);
    ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('Z', axisOrigin.x + azX - 8, axisOrigin.y + azY - 2);

  }, [
    clashes,
    selectedClash,
    hoveredClash,
    rotation,
    zoom,
    pan,
    showWireframe,
    showGrid,
    project3D,
    bounds,
    statusColors,
  ]);

  // Mouse Orbit & Pan handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button === 2 || e.shiftKey) {
      // Pan
      setIsPanning(true);
    } else {
      // Rotate Orbit
      setIsDragging(true);
    }
    setDragStart({ x: e.clientX, y: e.clientY });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const curX = e.clientX - rect.left;
    const curY = e.clientY - rect.top;
    setMousePos({ x: curX, y: curY });

    if (isDragging) {
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      setRotation((prev) => ({
        yaw: (prev.yaw + dx * 0.6) % 360,
        pitch: Math.max(5, Math.min(85, prev.pitch + dy * 0.4)),
      }));
      setDragStart({ x: e.clientX, y: e.clientY });
    } else if (isPanning) {
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
      setDragStart({ x: e.clientX, y: e.clientY });
    } else {
      // Test hover on points
      const found = projectedPoints.current.find((p) => {
        const dist = Math.hypot(p.x - curX, p.y - curY);
        return dist <= p.r;
      });
      setHoveredClash(found ? found.clash : null);
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
    setIsPanning(false);
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    const clicked = projectedPoints.current.find((p) => {
      const dist = Math.hypot(p.x - clickX, p.y - clickY);
      return dist <= p.r + 4;
    });

    if (clicked) {
      onSelectClash(clicked.clash);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((prev) => Math.max(0.3, Math.min(4.5, prev * zoomFactor)));
  };

  const resetHome = () => {
    setRotation({ pitch: 28, yaw: 45 });
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
    setViewMode('3d');
  };

  const setViewOrientation = (mode: 'top' | 'front' | 'iso') => {
    if (mode === 'top') {
      setRotation({ pitch: 85, yaw: 0 });
    } else if (mode === 'front') {
      setRotation({ pitch: 5, yaw: 0 });
    } else {
      setRotation({ pitch: 28, yaw: 45 });
    }
  };

  return (
    <div
      ref={containerRef}
      id="clash-3d-point-viewer"
      className="relative w-full h-full min-h-[480px] bg-[#1e293b] rounded-lg overflow-hidden border border-slate-700 shadow-xs flex flex-col select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Top Header Bar inside 3D Viewport matching Bento Grid */}
      <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-2 bg-slate-900/85 backdrop-blur-md px-3 py-1.5 rounded border border-slate-700 text-xs text-slate-200 shadow-xs">
        <div className="flex items-center gap-1.5 font-bold text-white uppercase text-[11px] tracking-wider">
          <Rotate3d className="w-3.5 h-3.5 text-blue-400" />
          <span>3D Clash Spatial Mockup</span>
        </div>
        <span className="text-slate-600">|</span>
        <span className="text-slate-300 text-[11px]">
          <strong className="text-blue-400 font-mono">{clashes.length}</strong> Points
        </span>

        {selectedClash && (
          <>
            <span className="text-slate-600">|</span>
            <button
              id="btn-pointmap-focus-beacon"
              onClick={() => focusBeacon(selectedClash)}
              className="px-2 py-0.5 bg-amber-600 hover:bg-amber-500 text-white rounded text-[10px] font-bold flex items-center gap-1 transition shadow-xs cursor-pointer animate-pulse"
              title={`Enfocar baliza del conflicto "${selectedClash.name}"`}
            >
              <LocateFixed className="w-3 h-3 text-amber-200" />
              <span>Enfocar Baliza</span>
            </button>
          </>
        )}
      </div>

      {/* Viewport Action Controls (Right side bar) */}
      <div className="absolute top-2.5 right-2.5 z-10 flex flex-col gap-1 bg-slate-900/90 backdrop-blur-md p-1 rounded border border-slate-700 shadow-md text-slate-300">
        <button
          id="btn-view-home"
          title="Home View (Isometric)"
          onClick={resetHome}
          className="p-1.5 hover:bg-slate-700 rounded text-slate-300 hover:text-white transition"
        >
          <Home className="w-3.5 h-3.5" />
        </button>
        <button
          id="btn-view-zoom-in"
          title="Zoom In"
          onClick={() => setZoom((z) => Math.min(4.5, z * 1.2))}
          className="p-1.5 hover:bg-slate-700 rounded text-slate-300 hover:text-white transition"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          id="btn-view-zoom-out"
          title="Zoom Out"
          onClick={() => setZoom((z) => Math.max(0.3, z * 0.8))}
          className="p-1.5 hover:bg-slate-700 rounded text-slate-300 hover:text-white transition"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <div className="w-full h-px bg-slate-700 my-0.5" />
        <button
          id="btn-toggle-wireframe"
          title="Toggle Building Wireframe"
          onClick={() => setShowWireframe(!showWireframe)}
          className={`p-1.5 rounded transition ${showWireframe ? 'bg-blue-600/40 text-blue-300' : 'hover:bg-slate-700 text-slate-400'}`}
        >
          <Layers className="w-3.5 h-3.5" />
        </button>
        <button
          id="btn-toggle-grid"
          title="Toggle Grid"
          onClick={() => setShowGrid(!showGrid)}
          className={`p-1.5 rounded transition ${showGrid ? 'bg-blue-600/40 text-blue-300' : 'hover:bg-slate-700 text-slate-400'}`}
        >
          <Grid className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Navisworks ViewCube (Top Right Miniature) */}
      <div className="absolute top-2.5 right-12 z-10 bg-slate-900/85 backdrop-blur-sm border border-slate-700 rounded p-1 flex gap-1 text-[10px] font-mono text-slate-300">
        <button
          onClick={() => setViewOrientation('iso')}
          className="px-1.5 py-0.5 hover:bg-blue-600 hover:text-white rounded transition"
        >
          ISO
        </button>
        <button
          onClick={() => setViewOrientation('top')}
          className="px-1.5 py-0.5 hover:bg-blue-600 hover:text-white rounded transition"
        >
          TOP
        </button>
        <button
          onClick={() => setViewOrientation('front')}
          className="px-1.5 py-0.5 hover:bg-blue-600 hover:text-white rounded transition"
        >
          FRONT
        </button>
      </div>

      {/* Interactive 3D Canvas */}
      <canvas
        ref={canvasRef}
        id="canvas-point-cloud"
        className="w-full h-full flex-1 cursor-grab active:cursor-grabbing"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onClick={handleClick}
        onWheel={handleWheel}
      />

      {/* Hover Tooltip Overlay */}
      {hoveredClash && (
        <div
          className="absolute z-20 pointer-events-none bg-slate-900/95 text-white border border-slate-600 p-2.5 rounded-md shadow-2xl text-xs w-64 backdrop-blur-md"
          style={{
            left: Math.min(mousePos.x + 12, (canvasRef.current?.clientWidth || 300) - 270),
            top: Math.max(10, mousePos.y - 85),
          }}
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-700 pb-1.5 mb-1.5">
            <span className="font-bold text-sm text-sky-400 flex items-center gap-1.5">
              <Crosshair className="w-3.5 h-3.5" />
              {hoveredClash.name}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] uppercase font-bold text-white shadow-sm ${statusColors[hoveredClash.status]?.bg || 'bg-red-500'}`}
            >
              {hoveredClash.status}
            </span>
          </div>

          <div className="space-y-1 text-slate-300 text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-400">Distance:</span>
              <span className="font-mono text-amber-300">{hoveredClash.distance.toFixed(3)} m</span>
            </div>
            {hoveredClash.gridLocation && (
              <div className="flex justify-between">
                <span className="text-slate-400">Grid:</span>
                <span className="truncate max-w-[140px]">{hoveredClash.gridLocation}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-400">Item 1:</span>
              <span className="text-red-300 truncate max-w-[140px]">
                {hoveredClash.item1.itemName || hoveredClash.item1.layer || 'Element'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Item 2:</span>
              <span className="text-emerald-300 truncate max-w-[140px]">
                {hoveredClash.item2.itemName || hoveredClash.item2.layer || 'Element'}
              </span>
            </div>
          </div>
          <div className="mt-1 text-[10px] text-slate-400 italic text-center pt-1 border-t border-slate-800">
            Click to inspect properties
          </div>
        </div>
      )}

      {/* Bottom Status Counter & Legend (Matching screenshot badge) */}
      <div className="absolute bottom-2 left-2 z-10 flex flex-wrap items-center gap-2 bg-slate-900/90 backdrop-blur-md px-3 py-1.5 rounded-lg border border-slate-700/80 text-[11px] text-slate-300 shadow">
        <div className="flex items-center gap-1.5 bg-slate-800 px-2 py-0.5 rounded font-mono font-bold text-white border border-slate-700">
          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></span>
          <span>{clashes.length} Clashes</span>
        </div>

        {/* Legend */}
        <div className="flex items-center gap-2 pl-1 border-l border-slate-700 text-[10px]">
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-red-500"></span> New
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-sky-500"></span> Active
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-orange-500"></span> Reviewed
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Approved
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-400"></span> Resolved
          </span>
        </div>
      </div>

      {/* Nav Instructions tooltip in bottom right */}
      <div className="absolute bottom-2 right-2 z-10 text-[10px] text-slate-500 hidden sm:block bg-slate-900/60 px-2 py-1 rounded">
        Drag: Orbit • Shift+Drag: Pan • Scroll: Zoom
      </div>
    </div>
  );
};
