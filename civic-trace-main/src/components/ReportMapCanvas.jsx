import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  boundsFromMarkers,
  buildMapMarkers,
  clusterMapMarkers,
} from '../utils/mapLogic.js';

const DEFAULT_CENTER = [9.082, 8.6753];
const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

const MARKER_ICON_STYLE =
  'width:28px;height:36px;display:flex;align-items:flex-start;justify-content:center;filter:drop-shadow(0 2px 3px rgba(16,42,67,0.35));';

function buildPinSvg(active) {
  const fill = active ? '#102A43' : '#168C83';
  const ring = active
    ? '<circle cx="12" cy="12" r="8.5" fill="none" stroke="#35B8A9" stroke-width="2"/>'
    : '';
  return `<div style="${MARKER_ICON_STYLE}"><svg viewBox="0 0 24 36" width="28" height="36" aria-hidden="true" focusable="false"><path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 24 12 24s12-15 12-24C24 5.4 18.6 0 12 0z" fill="${fill}" stroke="#FFFFFF" stroke-width="2"/><circle cx="12" cy="12" r="4.2" fill="#FFFFFF"/>${ring}</svg></div>`;
}

/**
 * Leaflet-powered public report map with zoom-aware marker clustering.
 *
 * The map is intentionally lightweight: markers are div-icons (no external
 * image assets), tiles come from OpenStreetMap, and clicking a single marker
 * selects the report while clicking a cluster zooms into its members.
 */
export function ReportMapCanvas({
  reports = [],
  activeReportId = null,
  focusRequest = null,
  onSelectReport,
  className = 'h-80',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const markerSignatureRef = useRef(null);
  const propsRef = useRef({ reports, activeReportId, onSelectReport });
  const [tileIssue, setTileIssue] = useState(false);
  const tileIssueRef = useRef(false);

  propsRef.current = { reports, activeReportId, onSelectReport };

  const draw = () => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    const {
      reports: currentReports,
      activeReportId: currentActiveId,
      onSelectReport: selectReport,
    } = propsRef.current;

    layer.clearLayers();
    const markers = buildMapMarkers(currentReports);
    const zoom = map.getZoom();
    const clusters = clusterMapMarkers(markers, { zoom, cellSize: 64 });
    const activeKey = currentActiveId == null ? null : String(currentActiveId);

    for (const cluster of clusters) {
      if (cluster.count > 1) {
        const icon = L.divIcon({
          className: 'civic-map-cluster',
          html: `<div style="width:38px;height:38px;border-radius:9999px;background:#102A43;color:#fff;border:3px solid #35B8A9;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;box-shadow:0 2px 6px rgba(16,42,67,0.35);">${cluster.count}</div>`,
          iconSize: [38, 38],
          iconAnchor: [19, 19],
        });
        const marker = L.marker([cluster.lat, cluster.lng], {
          icon,
          keyboard: true,
          title: `${cluster.count} reports in this area`,
          alt: `${cluster.count} reports in this area`,
          riseOnHover: true,
        });
        marker.on('click', () => {
          const memberBounds = boundsFromMarkers(cluster.markers);
          if (!memberBounds) return;
          const [[south, west], [north, east]] = memberBounds;
          if (south === north && west === east) {
            map.setView([south, west], Math.min(map.getZoom() + 2, 17), {
              animate: true,
            });
          } else {
            map.fitBounds(memberBounds, {
              padding: [48, 48],
              maxZoom: Math.max(map.getZoom() + 2, 14),
              animate: true,
            });
          }
        });
        marker.addTo(layer);
        continue;
      }

      const markerData = cluster.markers[0];
      const report = markerData.report || {};
      const isActive =
        activeKey != null && String(markerData.id) === activeKey;
      const icon = L.divIcon({
        className: 'civic-map-marker',
        html: buildPinSvg(isActive),
        iconSize: [28, 36],
        iconAnchor: [14, 36],
      });
      const marker = L.marker([markerData.lat, markerData.lng], {
        icon,
        keyboard: true,
        title: report.title || 'Report location',
        alt: `${report.title || 'Report'} at ${report.lga || ''}, ${report.state || ''}`,
        riseOnHover: true,
      });
      marker.on('click', () => {
        propsRef.current.onSelectReport?.(report);
      });

      const tooltipEl = document.createElement('div');
      tooltipEl.style.fontSize = '12px';
      tooltipEl.style.fontWeight = '600';
      tooltipEl.textContent = `${report.title || 'Report'}${
        report.lga ? ` · ${report.lga}, ${report.state || ''}` : ''
      }`;
      marker.bindTooltip(tooltipEl, {
        direction: 'top',
        offset: [0, -32],
        opacity: 0.95,
      });
      marker.addTo(layer);
    }

    // Only fit the view when the plotted set actually changes, so selecting
    // a marker or toggling highlight state does not reset the user's pan/zoom.
    const signature = markers
      .map((marker) => `${marker.id}:${marker.lat.toFixed(5)}:${marker.lng.toFixed(5)}`)
      .join('|');
    if (signature !== markerSignatureRef.current) {
      markerSignatureRef.current = signature;
      if (markers.length === 0) {
        map.setView(DEFAULT_CENTER, 6, { animate: false });
      } else if (markers.length === 1) {
        map.setView([markers[0].lat, markers[0].lng], 11, { animate: false });
      } else {
        const bounds = boundsFromMarkers(markers);
        if (bounds) {
          const [[south, west], [north, east]] = bounds;
          if (south === north && west === east) {
            map.setView([south, west], 11, { animate: false });
          } else {
            map.fitBounds(bounds, {
              padding: [36, 36],
              maxZoom: 12,
              animate: false,
            });
          }
        }
      }
    }
  };

  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const map = L.map(container, {
      center: DEFAULT_CENTER,
      zoom: 6,
      minZoom: 4,
      maxZoom: 18,
      scrollWheelZoom: false,
      zoomControl: true,
    });
    mapRef.current = map;

    const tileLayer = L.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: TILE_ATTRIBUTION,
    });
    tileLayer.on('tileerror', () => {
      if (!tileIssueRef.current) {
        tileIssueRef.current = true;
        setTileIssue(true);
      }
    });
    tileLayer.addTo(map);

    layerRef.current = L.layerGroup().addTo(map);

    const handleZoomEnd = () => {
      drawRef.current?.();
    };
    map.on('zoomend', handleZoomEnd);

    // Ensure Leaflet measures the final layout size after the first paint.
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 0);

    let observer;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        map.invalidateSize();
      });
      observer.observe(container);
    }

    return () => {
      window.clearTimeout(resizeTimer);
      if (observer) observer.disconnect();
      map.off('zoomend', handleZoomEnd);
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      markerSignatureRef.current = null;
    };
  }, []);

  useEffect(() => {
    drawRef.current?.();
  }, [reports, activeReportId]);

  useEffect(() => {
    if (!focusRequest || focusRequest.id == null) return;
    const map = mapRef.current;
    if (!map) return;
    const target = buildMapMarkers(reports).find(
      (marker) => String(marker.id) === String(focusRequest.id)
    );
    if (!target) return;
    map.setView(
      [target.lat, target.lng],
      Math.max(map.getZoom(), 13),
      { animate: true }
    );
  }, [focusRequest, reports]);

  return (
    <div className={`relative w-full ${className} rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-[#30414D] bg-[#E2E8F0] dark:bg-[#101820]`}>
      <div
        ref={containerRef}
        role="region"
        aria-label="Interactive map of public reports"
        className="w-full h-full"
      />
      {tileIssue && (
        <div
          role="status"
          className="absolute top-2 left-1/2 -translate-x-1/2 z-[900] max-w-[90%] px-3 py-1.5 rounded bg-white/95 dark:bg-[#192630]/95 border border-amber-300 dark:border-amber-700 text-[11px] font-medium text-amber-900 dark:text-amber-200 shadow-sm text-center pointer-events-none"
        >
          Basemap tiles are unavailable. Markers, selection, and the report list
          still work.
        </div>
      )}
    </div>
  );
}
