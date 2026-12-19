import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Loader2, MapPin, X } from 'lucide-react';
import { formatCoordinates, normalizeCoordinates } from '../utils/mapLogic.js';

const DEFAULT_CENTER = { lat: 9.082, lng: 8.6753 };
const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

function createPinIcon() {
  return L.divIcon({
    className: 'civic-location-pin',
    html: `<div style="width:32px;height:40px;display:flex;align-items:flex-start;justify-content:center;filter:drop-shadow(0 2px 4px rgba(16,42,67,0.35));"><svg viewBox="0 0 24 36" width="32" height="40" aria-hidden="true" focusable="false"><path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 24 12 24s12-15 12-24C24 5.4 18.6 0 12 0z" fill="#168C83" stroke="#FFFFFF" stroke-width="2"/><circle cx="12" cy="12" r="4.2" fill="#FFFFFF"/></svg></div>`,
    iconSize: [32, 40],
    iconAnchor: [16, 40],
  });
}

function roundCoord(value) {
  return Number(Number(value).toFixed(6));
}

/**
 * Interactive Leaflet location picker shared by the Submit and Edit flows.
 *
 * - Click the map or drag the pin to set coordinates (optional).
 * - "Use my current location" uses the browser Geolocation API with a clear
 *   fallback message when unavailable or denied.
 * - Keyboard/accessibility fallback: the parent form exposes manual
 *   latitude/longitude inputs alongside this map.
 */
export function LocationPickerMap({
  latitude,
  longitude,
  onChange,
  center,
  disabled = false,
  heightClass = 'h-64',
  label = 'Click the map to place a pin',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onChangeRef = useRef(onChange);
  const disabledRef = useRef(disabled);
  const [geoState, setGeoState] = useState({ status: 'idle', message: '' });
  const [tileIssue, setTileIssue] = useState(false);
  const tileIssueRef = useRef(false);

  onChangeRef.current = onChange;
  disabledRef.current = disabled;

  const coords = normalizeCoordinates(latitude, longitude);
  const fallbackCenter = normalizeCoordinates(center?.lat, center?.lng) || DEFAULT_CENTER;
  const centerLat = fallbackCenter.lat;
  const centerLng = fallbackCenter.lng;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const initial = normalizeCoordinates(
      latitude,
      longitude
    ) || { lat: centerLat, lng: centerLng };
    const map = L.map(container, {
      center: [initial.lat, initial.lng],
      zoom: normalizeCoordinates(latitude, longitude) ? 13 : 9,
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

    map.on('click', (event) => {
      if (disabledRef.current) return;
      onChangeRef.current?.({
        lat: roundCoord(event.latlng.lat),
        lng: roundCoord(event.latlng.lng),
      });
    });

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
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      map.remove();
      mapRef.current = null;
    };
    // Map is created once on mount; subsequent state sync happens below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Synchronize the marker and view with coordinate prop changes (manual
  // inputs, geolocation, state changes, clearing the pin).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!coords) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      return;
    }

    if (!markerRef.current) {
      const marker = L.marker([coords.lat, coords.lng], {
        icon: createPinIcon(),
        draggable: !disabled,
        keyboard: true,
        title: 'Selected report location',
        alt: `Selected location at ${formatCoordinates(coords)}`,
      });
      marker.on('dragend', () => {
        const position = marker.getLatLng();
        onChangeRef.current?.({
          lat: roundCoord(position.lat),
          lng: roundCoord(position.lng),
        });
      });
      marker.addTo(map);
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng([coords.lat, coords.lng]);
      if (markerRef.current.dragging) {
        if (disabled) markerRef.current.dragging.disable();
        else markerRef.current.dragging.enable();
      }
    }

    const currentCenter = map.getCenter();
    if (currentCenter.distanceTo(L.latLng(coords.lat, coords.lng)) > 120) {
      map.panTo([coords.lat, coords.lng], { animate: true });
    }
  }, [coords?.lat, coords?.lng, disabled]);

  // Recenter the map when the requested state/centre changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (normalizeCoordinates(latitude, longitude)) return;
    map.setView([centerLat, centerLng], Math.max(map.getZoom(), 9), {
      animate: false,
    });
    // Only react to a centre change (state selection), not every coordinate edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerLat, centerLng]);

  const handleUseMyLocation = () => {
    if (disabled) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoState({
        status: 'error',
        message:
          'Geolocation is not supported by this browser. Click the map to place a pin instead.',
      });
      return;
    }
    setGeoState({ status: 'locating', message: 'Finding your current location…' });
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next = {
          lat: roundCoord(position.coords.latitude),
          lng: roundCoord(position.coords.longitude),
        };
        setGeoState({
          status: 'success',
          message: 'Pin moved to your current location.',
        });
        onChangeRef.current?.(next);
      },
      (error) => {
        const message =
          error?.code === 1
            ? 'Location permission was denied. Click the map to pin the issue manually.'
            : 'Unable to determine your location. Click the map to pin the issue manually.';
        setGeoState({ status: 'error', message });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const handleClear = () => {
    if (disabled) return;
    setGeoState({ status: 'idle', message: '' });
    onChangeRef.current?.(null);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-[#102A43] dark:text-[#F2F6F8] inline-flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-[#168C83] dark:text-[#35B8A9]" aria-hidden="true" />
          <span>{label}</span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleUseMyLocation}
            disabled={disabled || geoState.status === 'locating'}
            className="px-2.5 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8] hover:border-[#168C83] dark:hover:border-[#35B8A9] inline-flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {geoState.status === 'locating' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Use my current location</span>
          </button>
          {coords && (
            <button
              type="button"
              onClick={handleClear}
              disabled={disabled}
              className="px-2.5 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-xs font-semibold text-[#263746] dark:text-[#A6B4BF] hover:border-red-400 inline-flex items-center gap-1 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear pin</span>
            </button>
          )}
        </div>
      </div>

      <div className={`relative w-full ${heightClass} rounded-lg overflow-hidden border border-[#CBD5E1] dark:border-[#30414D] bg-[#E2E8F0] dark:bg-[#101820]`}>
        <div
          ref={containerRef}
          role="region"
          aria-label="Location picker map. Click to place a pin, or drag the pin to adjust it."
          className="w-full h-full"
        />
        {tileIssue && (
          <div
            role="status"
            className="absolute top-2 left-1/2 -translate-x-1/2 z-[900] max-w-[90%] px-3 py-1.5 rounded bg-white/95 dark:bg-[#192630]/95 border border-amber-300 dark:border-amber-700 text-[11px] font-medium text-amber-900 dark:text-amber-200 shadow-sm text-center pointer-events-none"
          >
            Basemap tiles are unavailable. You can still click the map or type
            coordinates below.
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span
          className={`font-mono tabular-nums ${
            coords
              ? 'text-[#102A43] dark:text-[#F2F6F8]'
              : 'text-[#64748B] dark:text-[#A6B4BF]'
          }`}
        >
          {coords ? formatCoordinates(coords) : 'No pin selected (coordinates optional)'}
        </span>
        {geoState.message && (
          <span
            role={geoState.status === 'error' ? 'alert' : 'status'}
            className={
              geoState.status === 'error'
                ? 'text-red-700 dark:text-red-300'
                : 'text-[#64748B] dark:text-[#A6B4BF]'
            }
          >
            {geoState.message}
          </span>
        )}
      </div>
      <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
        Click the map or drag the pin to set the exact location. Keyboard users
        can enter latitude and longitude in the fields below.
      </p>
    </div>
  );
}
