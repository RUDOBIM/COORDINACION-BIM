import React from 'react';
import { X, HelpCircle, FileCode, CheckCircle, Rotate3d, Layers } from 'lucide-react';

interface HelpModalProps {
  onClose: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-300 w-full max-w-2xl rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <HelpCircle className="w-5 h-5 text-blue-600" />
            <h2 className="font-bold text-slate-800 text-base">Navisworks Clash Detective Dashboard Guide</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs text-slate-700 overflow-y-auto">
          {/* Section 1: How to export XML */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
            <h3 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
              <FileCode className="w-4 h-4 text-blue-600" />
              1. How to export Clash Reports from Autodesk Navisworks Manage
            </h3>
            <ol className="list-decimal list-inside space-y-1 text-slate-600 pl-1 leading-relaxed">
              <li>Open <strong>Clash Detective</strong> window in Autodesk Navisworks Manage.</li>
              <li>Run your batch tests (e.g. <em>ARC vs MEP</em>, <em>HVAC vs Agua Purificada</em>, <em>STR vs MEP</em>).</li>
              <li>Navigate to the <strong>Report</strong> tab.</li>
              <li>Under <strong>Report Format</strong>, select <strong>XML</strong>.</li>
              <li>Check <em>Quick Properties</em>, <em>Clash Point</em>, <em>SmartTags</em>, and <em>Grid Location</em>.</li>
              <li>Click <strong>Write Report</strong> and save the <code>.xml</code> file.</li>
              <li>Drag and drop the <code>.xml</code> file directly onto this dashboard.</li>
            </ol>
          </div>

          {/* Section 2: Status color system */}
          <div className="space-y-2">
            <h3 className="font-bold text-slate-900 text-sm">2. Clash Status Color System</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono">
              <div className="flex items-center gap-2 p-2 rounded bg-red-50 border border-red-200">
                <span className="w-3 h-3 rounded-full bg-red-500"></span>
                <span className="font-bold text-red-700">new</span>
                <span className="text-slate-500 text-[11px] font-sans">— First time detected collision</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-sky-50 border border-sky-200">
                <span className="w-3 h-3 rounded-full bg-sky-500"></span>
                <span className="font-bold text-sky-700">active</span>
                <span className="text-slate-500 text-[11px] font-sans">— Unresolved in subsequent test runs</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-orange-50 border border-orange-200">
                <span className="w-3 h-3 rounded-full bg-orange-500"></span>
                <span className="font-bold text-orange-700">reviewed</span>
                <span className="text-slate-500 text-[11px] font-sans">— Assigned or under coordination</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-emerald-50 border border-emerald-200">
                <span className="w-3 h-3 rounded-full bg-emerald-500"></span>
                <span className="font-bold text-emerald-700">approved</span>
                <span className="text-slate-500 text-[11px] font-sans">— Accepted clearance / tolerance</span>
              </div>
              <div className="flex items-center gap-2 p-2 rounded bg-amber-50 border border-amber-200 sm:col-span-2">
                <span className="w-3 h-3 rounded-full bg-amber-400"></span>
                <span className="font-bold text-amber-700">resolved</span>
                <span className="text-slate-500 text-[11px] font-sans">— Collision fixed in BIM authoring tool (Revit / IFC)</span>
              </div>
            </div>
          </div>

          {/* Section 3: 3D Navigation */}
          <div className="space-y-1.5 bg-blue-50/60 border border-blue-200 rounded-lg p-3">
            <h3 className="font-bold text-blue-900 flex items-center gap-1.5">
              <Rotate3d className="w-4 h-4 text-blue-600" />
              3. Navisworks 3D Point Map Navigation
            </h3>
            <p className="text-blue-800 text-[11px] leading-relaxed">
              • <strong>Left Mouse Drag:</strong> Orbit camera in 3D around the building model.<br />
              • <strong>Right Mouse Drag / Shift + Drag:</strong> Pan viewport.<br />
              • <strong>Scroll Wheel:</strong> Zoom in / zoom out.<br />
              • <strong>Click on any 3D point:</strong> Selects and highlights the clash in the table and opens the property cards.<br />
              • <strong>Show Image Button:</strong> Displays an interactive 3D solid volume rendering of the two colliding components.
            </p>
          </div>
        </div>

        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded text-xs font-semibold transition"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
