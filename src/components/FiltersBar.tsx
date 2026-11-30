import React from 'react';
import { FilterState } from '../types';
import { Eraser, Filter, ChevronDown, Search } from 'lucide-react';

interface FiltersBarProps {
  filters: FilterState;
  onFilterChange: <K extends keyof FilterState>(key: K, value: FilterState[K]) => void;
  onResetFilters: () => void;
  availableTests: string[];
  availableGroups: string[];
  availableNames: string[];
  availableAssigned: string[];
  availableApproved: string[];
}

export const FiltersBar: React.FC<FiltersBarProps> = ({
  filters,
  onFilterChange,
  onResetFilters,
  availableTests,
  availableGroups,
  availableNames,
  availableAssigned,
  availableApproved,
}) => {
  return (
    <div id="filters-bar-container" className="bg-white rounded-lg border border-slate-200 p-3 shadow-xs flex flex-col gap-2.5">
      <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
        <div className="flex items-center gap-2">
          <Filter className="w-3.5 h-3.5 text-blue-600" />
          <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Quick Slicers & Filters</span>
        </div>
        <span className="text-[10px] text-slate-400 font-mono">Dynamic Multi-Attribute Slicing</span>
      </div>

      {/* Slicers Grid (2 Rows x 3 Columns) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {/* Slicer 1: Tests */}
        <div className="flex flex-col gap-1">
          <label className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Select Test</label>
          <div className="relative">
            <select
              id="filter-test"
              value={filters.testName}
              onChange={(e) => onFilterChange('testName', e.target.value)}
              className="w-full text-xs bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded px-2.5 py-1.5 pr-7 text-slate-800 font-medium focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white transition appearance-none cursor-pointer"
            >
              {availableTests.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-2 pointer-events-none" />
          </div>
        </div>

        {/* Slicer 2: Clash Group */}
        <div className="flex flex-col gap-1">
          <label className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Clash Group</label>
          <div className="relative">
            <select
              id="filter-group"
              value={filters.clashGroup}
              onChange={(e) => onFilterChange('clashGroup', e.target.value)}
              className="w-full text-xs bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded px-2.5 py-1.5 pr-7 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white transition appearance-none cursor-pointer"
            >
              <option value="All">All Groups</option>
              {availableGroups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-2 pointer-events-none" />
          </div>
        </div>

        {/* Slicer 3: Clash Name */}
        <div className="flex flex-col gap-1">
          <label className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Clash Name</label>
          <div className="relative">
            <select
              id="filter-name"
              value={filters.clashName}
              onChange={(e) => onFilterChange('clashName', e.target.value)}
              className="w-full text-xs bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded px-2.5 py-1.5 pr-7 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white transition appearance-none cursor-pointer"
            >
              <option value="All">All Names</option>
              {availableNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-2 pointer-events-none" />
          </div>
        </div>

        {/* Slicer 4: Clash Status */}
        <div className="flex flex-col gap-1">
          <label className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Clash Status</label>
          <div className="relative">
            <select
              id="filter-status"
              value={filters.clashStatus}
              onChange={(e) => onFilterChange('clashStatus', e.target.value)}
              className="w-full text-xs bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded px-2.5 py-1.5 pr-7 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white transition appearance-none cursor-pointer"
            >
              <option value="All">All Statuses</option>
              <option value="new">NEW (Red)</option>
              <option value="active">ACTIVE (Blue)</option>
              <option value="reviewed">REVIEWED (Orange)</option>
              <option value="approved">APPROVED (Green)</option>
              <option value="resolved">RESOLVED (Yellow)</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-2 pointer-events-none" />
          </div>
        </div>

        {/* Slicer 5: Assigned To */}
        <div className="flex flex-col gap-1">
          <label className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Assigned To</label>
          <div className="relative">
            <select
              id="filter-assigned"
              value={filters.assignedTo}
              onChange={(e) => onFilterChange('assignedTo', e.target.value)}
              className="w-full text-xs bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded px-2.5 py-1.5 pr-7 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white transition appearance-none cursor-pointer"
            >
              <option value="All">Assignee: Any</option>
              {availableAssigned.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-2 pointer-events-none" />
          </div>
        </div>

        {/* Slicer 6: Approved By */}
        <div className="flex flex-col gap-1">
          <label className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Approved By</label>
          <div className="relative">
            <select
              id="filter-approved"
              value={filters.approvedBy}
              onChange={(e) => onFilterChange('approvedBy', e.target.value)}
              className="w-full text-xs bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded px-2.5 py-1.5 pr-7 text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white transition appearance-none cursor-pointer"
            >
              <option value="All">Approved: Any</option>
              {availableApproved.map((ap) => (
                <option key={ap} value={ap}>
                  {ap}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 top-2 pointer-events-none" />
          </div>
        </div>
      </div>
    </div>
  );
};
