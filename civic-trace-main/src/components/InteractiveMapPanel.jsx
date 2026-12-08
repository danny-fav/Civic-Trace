import { Layers, MapPin } from 'lucide-react';
import { BRAND_ASSETS } from '../data/mockData.js';
import { StatusBadge } from './StatusBadge.jsx';

export function InteractiveMapPanel({
  reports = [],
  selectedState,
  onSelectState,
  onSelectReport,
  activeReportId,
  heightClass = 'h-80',
}) {
  const mapBg =
    selectedState === 'FCT Abuja'
      ? BRAND_ASSETS.maps.abuja
      : selectedState === 'Oyo State'
      ? BRAND_ASSETS.maps.yaba
      : BRAND_ASSETS.maps.lekki;

  const stateClusters = [
    { name: 'Lagos State', short: 'Lagos', pos: 'bottom-6 left-4' },
    { name: 'FCT Abuja', short: 'Abuja FCT', pos: 'top-5 left-5' },
    { name: 'Oyo State', short: 'Oyo / Ibadan', pos: 'bottom-16 left-1/3' },
    { name: 'Rivers State', short: 'Rivers', pos: 'bottom-6 right-5' },
  ];

  return (
    <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
            Civic Map View
          </h2>
        </div>
        <span className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
          {reports.length} plotted {reports.length === 1 ? 'report' : 'reports'}
        </span>
      </div>

      <div
        className={`relative w-full ${heightClass} rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-[#30414D] bg-[#E2E8F0] dark:bg-[#101820]`}
      >
        <img
          src={mapBg}
          alt="Nigeria civic incident map preview"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-90 dark:opacity-75"
        />
        <div className="absolute inset-0 bg-[#102A43]/15 dark:bg-[#101820]/35 pointer-events-none" />

        {stateClusters.map((cluster) => {
          const count = reports.filter((r) => r.state === cluster.name).length;
          const isSelected = selectedState === cluster.name;
          return (
            <button
              key={cluster.name}
              type="button"
              onClick={() => onSelectState?.(isSelected ? '' : cluster.name)}
              className={`absolute ${cluster.pos} px-2.5 py-1.5 rounded text-xs font-semibold border shadow-sm flex items-center gap-1.5 transition-colors ${
                isSelected
                  ? 'bg-[#168C83] text-white border-[#168C83] dark:bg-[#35B8A9] dark:text-[#101820] dark:border-[#35B8A9]'
                  : 'bg-white/95 dark:bg-[#192630]/95 text-[#102A43] dark:text-[#F2F6F8] border-[#E2E8F0] dark:border-[#30414D] hover:border-[#168C83]'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{cluster.short}</span>
              <span className="tabular-nums opacity-80">({count})</span>
            </button>
          );
        })}
      </div>

      {/* Corresponding Map Marker List */}
      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
        {reports.slice(0, 5).map((report) => {
          const isActive = activeReportId === report.id;
          return (
            <button
              key={report.id}
              type="button"
              onClick={() => onSelectReport?.(report)}
              className={`w-full text-left p-2.5 rounded border transition-colors flex items-start justify-between gap-2 ${
                isActive
                  ? 'bg-[#168C83]/10 border-[#168C83] dark:bg-[#35B8A9]/15 dark:border-[#35B8A9]'
                  : 'bg-[#F5F7F8] dark:bg-[#101820] border-[#E2E8F0] dark:border-[#30414D] hover:border-[#CBD5E1]'
              }`}
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8] truncate">
                  {report.title}
                </p>
                <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] mt-0.5 font-mono tabular-nums">
                  {report.lga}, {report.state}
                  {report.coordinates
                    ? ` · ${report.coordinates.lat.toFixed(4)}°N, ${report.coordinates.lng.toFixed(4)}°E`
                    : ''}
                </p>
              </div>
              <StatusBadge status={report.status} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
