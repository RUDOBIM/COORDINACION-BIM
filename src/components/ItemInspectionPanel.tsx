import React, { useState } from 'react';
import { ClashItem, ClashResult } from '../types';
import { generateClashSnapshotSvg } from '../utils/imageMatcher';
import {
  Copy,
  Check,
  FolderTree,
  FileCode,
  CheckSquare,
  Layers,
  Box,
  Tag,
  FileSpreadsheet,
  Camera,
  Maximize2,
  ExternalLink,
  MapPin,
  Ruler
} from 'lucide-react';

interface ItemInspectionPanelProps {
  clash: ClashResult | null;
  onOpenImageModal?: () => void;
  onShowViewpointTab?: () => void;
}

export const ItemInspectionPanel: React.FC<ItemInspectionPanelProps> = ({
  clash,
  onOpenImageModal,
  onShowViewpointTab,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (!clash) {
    return (
      <div className="bg-white rounded-lg border border-slate-200 p-8 text-center text-slate-400 shadow-xs">
        <Box className="w-8 h-8 mx-auto mb-2 text-slate-300 stroke-1" />
        <p className="text-xs font-medium">Selecciona un conflicto de la tabla para inspeccionar elementos y visualizar la imagen</p>
      </div>
    );
  }

  const clashImg = clash.imageUrl || generateClashSnapshotSvg(clash);

  const renderItemCard = (
    item: ClashItem,
    itemNumber: 1 | 2,
    topAccentBorder: string,
    badgeBg: string,
    title: string,
    disciplineLabel: string
  ) => {
    return (
      <div
        id={`item-${itemNumber}-card`}
        className={`bg-white rounded-lg shadow-xs border border-slate-200 ${topAccentBorder} flex flex-col overflow-hidden`}
      >
        {/* Card Header matching Bento Grid theme */}
        <div className="p-3 bg-slate-50/70 border-b border-slate-200 flex justify-between items-center">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${badgeBg}`}></span>
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              {title}: <span className="font-semibold text-slate-600">{item.itemName || disciplineLabel}</span>
            </h4>
          </div>
          {item.layer && (
            <span className="text-[10px] text-slate-500 font-mono bg-white px-2 py-0.5 rounded border border-slate-200 truncate max-w-[140px]">
              Layer: {item.layer}
            </span>
          )}
        </div>

        <div className="p-3 flex flex-col gap-2.5 flex-1 bg-white">
          {/* Tile 1: Element ID */}
          {item.elementId && (
            <div className="bg-blue-50/60 border border-blue-200/80 rounded p-2 flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase font-bold text-blue-600 block tracking-wider">Element ID</span>
                <span className="text-xs font-mono text-blue-950 break-all select-all font-bold">
                  {item.elementId}
                </span>
              </div>
              <button
                onClick={() => handleCopy(item.elementId || '', `elemid-${itemNumber}`)}
                className="p-1 text-blue-500 hover:text-blue-700 rounded transition hover:bg-blue-100"
                title="Copiar Element ID"
              >
                {copiedId === `elemid-${itemNumber}` ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          )}

          {/* Tile 2: Object GUID */}
          <div className="bg-slate-50 border border-slate-200/80 rounded p-2 flex items-center justify-between">
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Object GUID / ID</span>
              <span className="text-xs font-mono text-slate-800 break-all select-all font-medium">
                {item.guid || item.id || 'N/A'}
              </span>
            </div>
            {(item.guid || item.id) && (
              <button
                onClick={() => handleCopy(item.guid || item.id || '', `guid-${itemNumber}`)}
                className="p-1 text-slate-400 hover:text-blue-600 rounded transition hover:bg-slate-200/60"
                title="Copiar GUID"
              >
                {copiedId === `guid-${itemNumber}` ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>

          {/* Quick Properties Table */}
          <div className="border border-slate-200 rounded overflow-hidden">
            <div className="px-2.5 py-1 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase tracking-wider">
              <span>Propiedades Rápidas</span>
              <span className="font-normal lowercase font-mono">{item.properties?.length || 0} props</span>
            </div>
            <div className="max-h-32 overflow-y-auto bg-white">
              {item.properties && item.properties.length > 0 ? (
                <table className="w-full text-left border-collapse text-[11px]">
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {item.properties.map((prop, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/80">
                        <td className="py-1 px-2.5 font-medium text-slate-500 border-r border-slate-100 w-1/3 truncate max-w-[120px]">
                          {prop.name}
                        </td>
                        <td className="py-1 px-2.5 font-mono text-[11px] text-slate-800 break-all select-all">
                          {prop.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="p-2.5 text-center text-slate-400 text-xs italic">
                  Sin propiedades adicionales registradas
                </div>
              )}
            </div>
          </div>

          {/* Hierarchy Path */}
          <div className="border border-slate-200 rounded overflow-hidden flex-1 flex flex-col">
            <div className="px-2.5 py-1 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider">
              <FolderTree className="w-3 h-3 text-slate-400" />
              <span>Jerarquía de Modelo</span>
            </div>
            <div className="p-2 bg-slate-50/50 max-h-28 overflow-y-auto font-mono text-[11px] text-slate-700 space-y-1">
              {item.path && item.path.length > 0 ? (
                item.path.map((segment, idx) => {
                  const isLast = idx === item.path.length - 1;
                  return (
                    <div
                      key={idx}
                      className={`truncate ${isLast ? 'font-bold text-blue-700 bg-blue-50/60 p-0.5 rounded' : 'text-slate-600'}`}
                      style={{ paddingLeft: `${Math.min(idx * 8, 32)}px` }}
                      title={segment}
                    >
                      <span className="text-slate-400 select-none">{idx > 0 && '↳ '}</span>
                      <span>{segment}</span>
                    </div>
                  );
                })
              ) : (
                <div className="text-slate-400 italic text-[10px]">No hierarchy tree available</div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div id="clash-item-inspection-container" className="flex flex-col gap-3">
      {/* Quick Visual Viewpoint Header Banner */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3 w-full sm:w-auto">
          {/* Viewpoint Image Thumbnail */}
          <div
            onClick={onOpenImageModal || onShowViewpointTab}
            className="w-16 h-14 sm:w-20 sm:h-16 rounded-md overflow-hidden bg-slate-900 border border-slate-300 shadow-inner shrink-0 cursor-pointer group relative flex items-center justify-center"
            title="Clic para ampliar imagen del punto de vista"
          >
            <img
              src={clashImg}
              alt={`Snapshot ${clash.name}`}
              className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-200"
            />
            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
              <Maximize2 className="w-3.5 h-3.5" />
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-slate-900 text-sm">{clash.name}</span>
              <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                {clash.status}
              </span>
              {clash.hasCustomImage && (
                <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded font-medium">
                  ✓ Foto Vinculada
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-500 font-mono flex-wrap">
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3 text-slate-400" />
                <span>{clash.gridLocation || 'Grid 3d-Dd'}</span>
              </span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <Ruler className="w-3 h-3 text-slate-400" />
                <span className="text-amber-700 font-bold">{clash.distance !== undefined ? `${clash.distance.toFixed(3)}m` : '0.000m'}</span>
              </span>
              <span>•</span>
              <span className="truncate max-w-[140px]" title={clash.imageName}>
                {clash.imageName || 'cd000001.jpg'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
          {onShowViewpointTab && (
            <button
              onClick={onShowViewpointTab}
              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-xs font-semibold transition flex items-center gap-1.5 border border-slate-200"
            >
              <Camera className="w-3.5 h-3.5 text-blue-600" />
              <span>Ver en Panel</span>
            </button>
          )}
        </div>
      </div>

      {/* Item 1 & Item 2 Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {renderItemCard(
          clash.item1,
          1,
          'border-t-2 border-red-500',
          'bg-red-500',
          'Item 1',
          'Structural / Arch'
        )}
        {renderItemCard(
          clash.item2,
          2,
          'border-t-2 border-emerald-500',
          'bg-emerald-500',
          'Item 2',
          'MEP / Piping'
        )}
      </div>
    </div>
  );
};
