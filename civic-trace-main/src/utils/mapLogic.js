import { NIGERIAN_STATES } from './civicConstants.js';

const DEFAULT_NIGERIA_CENTER = { lat: 9.082, lng: 8.6753 };

/**
 * Normalize a latitude/longitude pair into finite WGS84 numbers.
 * Returns null when either value is missing, non-numeric, or out of range.
 */
export function normalizeCoordinates(lat, lng) {
  if (lat === null || lat === undefined || lat === '') return null;
  if (lng === null || lng === undefined || lng === '') return null;
  if (typeof lat === 'boolean' || typeof lng === 'boolean') return null;
  const numericLat = Number(lat);
  const numericLng = Number(lng);
  if (!Number.isFinite(numericLat) || !Number.isFinite(numericLng)) return null;
  if (numericLat < -90 || numericLat > 90) return null;
  if (numericLng < -180 || numericLng > 180) return null;
  return { lat: numericLat, lng: numericLng };
}

/**
 * Resolve coordinates from a frontend report (or marker) object.
 * Accepts the mapped `coordinates: { lat, lng }` shape and also raw
 * `latitude` / `longitude` fields for resilience.
 */
export function getReportCoordinates(report) {
  if (!report) return null;
  if (report.coordinates) {
    return normalizeCoordinates(report.coordinates.lat, report.coordinates.lng);
  }
  return normalizeCoordinates(report.latitude, report.longitude);
}

/**
 * Build plottable markers from reports, skipping reports without coordinates.
 */
export function buildMapMarkers(reports = []) {
  if (!Array.isArray(reports)) return [];
  const markers = [];
  for (const report of reports) {
    if (!report) continue;
    const coords = getReportCoordinates(report);
    if (!coords) continue;
    markers.push({
      id: report.id,
      lat: coords.lat,
      lng: coords.lng,
      report,
    });
  }
  return markers;
}

/**
 * Split reports into those that can be plotted and those that cannot.
 * Missing-coordinate reports remain available for accessible list fallback.
 */
export function splitReportsByCoordinates(reports = []) {
  const plotted = [];
  const missing = [];
  if (!Array.isArray(reports)) return { plotted, missing };
  for (const report of reports) {
    if (!report) continue;
    if (getReportCoordinates(report)) {
      plotted.push(report);
    } else {
      missing.push(report);
    }
  }
  return { plotted, missing };
}

/**
 * Project WGS84 coordinates to Web Mercator pixel space at a given zoom.
 * Used for deterministic zoom-aware marker clustering.
 */
export function projectToPixel(lat, lng, zoom = 6) {
  const safeZoom = Number.isFinite(zoom) ? Math.max(0, Math.min(22, zoom)) : 6;
  const scale = 256 * 2 ** safeZoom;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const x = ((lng + 180) / 360) * scale;
  const y =
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/**
 * Cluster markers using a zoom-aware pixel grid.
 *
 * Markers in the same grid cell at the requested zoom are grouped into a
 * single cluster whose centre is the mean of member coordinates. Output is
 * deterministic (sorted by member id before grouping) so React effects and
 * tests get stable results.
 */
export function clusterMapMarkers(markers = [], { zoom = 6, cellSize = 64 } = {}) {
  if (!Array.isArray(markers) || markers.length === 0) return [];
  const safeZoom = Number.isFinite(zoom) ? Math.max(0, Math.min(22, zoom)) : 6;
  const safeCell =
    Number.isFinite(cellSize) && cellSize > 0 ? cellSize : 64;

  const validMarkers = markers
    .map((marker) => {
      const coords = normalizeCoordinates(marker?.lat, marker?.lng);
      if (!coords) return null;
      return { ...marker, lat: coords.lat, lng: coords.lng };
    })
    .filter(Boolean)
    .sort((a, b) =>
      String(a.id).localeCompare(String(b.id), undefined, { numeric: true })
    );

  const buckets = new Map();
  for (const marker of validMarkers) {
    const pixel = projectToPixel(marker.lat, marker.lng, safeZoom);
    const gx = Math.floor(pixel.x / safeCell);
    const gy = Math.floor(pixel.y / safeCell);
    const key = `${gx}:${gy}`;
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.push(marker);
    } else {
      buckets.set(key, [marker]);
    }
  }

  const clusters = [];
  for (const group of buckets.values()) {
    const count = group.length;
    const lat =
      group.reduce((sum, marker) => sum + marker.lat, 0) / count;
    const lng =
      group.reduce((sum, marker) => sum + marker.lng, 0) / count;
    const firstId = group[0].id;
    const lastId = group[count - 1].id;
    clusters.push({
      id:
        count === 1
          ? `marker-${firstId}`
          : `cluster-${firstId}-${lastId}-${count}`,
      lat,
      lng,
      count,
      markers: group,
      markerIds: group.map((marker) => marker.id),
    });
  }

  clusters.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return String(a.id).localeCompare(String(b.id), undefined, {
      numeric: true,
    });
  });
  return clusters;
}

/**
 * Compute Leaflet-compatible bounds [[south, west], [north, east]].
 * Returns null when no valid markers exist.
 */
export function boundsFromMarkers(markers = []) {
  if (!Array.isArray(markers) || markers.length === 0) return null;
  let south = Infinity;
  let west = Infinity;
  let north = -Infinity;
  let east = -Infinity;

  for (const marker of markers) {
    const coords = normalizeCoordinates(marker?.lat, marker?.lng);
    if (!coords) continue;
    if (coords.lat < south) south = coords.lat;
    if (coords.lat > north) north = coords.lat;
    if (coords.lng < west) west = coords.lng;
    if (coords.lng > east) east = coords.lng;
  }

  if (![south, west, north, east].every(Number.isFinite)) return null;
  return [
    [south, west],
    [north, east],
  ];
}

/**
 * Convert bounds to the backend's bbox format: min_lng,min_lat,max_lng,max_lat.
 * Accepts Leaflet LatLngBounds (with getWest/getSouth/getEast/getNorth),
 * [[south, west], [north, east]], or { south, west, north, east }.
 * Returns null for invalid or degenerate bounds.
 */
export function buildBboxString(bounds) {
  if (!bounds) return null;

  let south;
  let west;
  let north;
  let east;

  if (
    typeof bounds.getWest === 'function' &&
    typeof bounds.getSouth === 'function' &&
    typeof bounds.getEast === 'function' &&
    typeof bounds.getNorth === 'function'
  ) {
    west = Number(bounds.getWest());
    south = Number(bounds.getSouth());
    east = Number(bounds.getEast());
    north = Number(bounds.getNorth());
  } else if (Array.isArray(bounds) && bounds.length === 2) {
    const first = bounds[0];
    const second = bounds[1];
    if (Array.isArray(first) && Array.isArray(second)) {
      south = Number(first[0]);
      west = Number(first[1]);
      north = Number(second[0]);
      east = Number(second[1]);
    } else if (first && second && typeof first === 'object' && typeof second === 'object') {
      south = Number(first.lat);
      west = Number(first.lng);
      north = Number(second.lat);
      east = Number(second.lng);
    }
  } else if (typeof bounds === 'object') {
    south = Number(bounds.south);
    west = Number(bounds.west);
    north = Number(bounds.north);
    east = Number(bounds.east);
  }

  if (![south, west, north, east].every(Number.isFinite)) return null;
  if (south < -90 || north > 90 || west < -180 || east > 180) return null;
  if (south >= north || west >= east) return null;

  return `${west.toFixed(6)},${south.toFixed(6)},${east.toFixed(6)},${north.toFixed(6)}`;
}

/**
 * Build query params for GET /api/v1/reports/map/.
 * Filters mirror the public list endpoint; `bbox` may be a bounds object,
 * array, or already-formatted string; `limit` caps returned markers.
 */
export function buildMapMarkersParams(filters = {}, options = {}) {
  const params = {};
  const search = typeof filters.search === 'string' ? filters.search.trim() : '';
  if (search) params.search = search;
  if (filters.category) params.category = filters.category;
  if (filters.status) params.status = filters.status;
  if (filters.state) params.state = filters.state;
  if (filters.lga) params.lga = filters.lga;

  if (options.bbox) {
    const bbox =
      typeof options.bbox === 'string'
        ? options.bbox.trim()
        : buildBboxString(options.bbox);
    if (bbox) params.bbox = bbox;
  }

  if (
    Number.isInteger(options.limit) &&
    options.limit > 0 &&
    options.limit <= 1000
  ) {
    params.limit = String(options.limit);
  }

  return params;
}

/**
 * Map GET /api/v1/reports/locations/ response into filter option objects.
 */
export function mapLocationsFromApi(payload) {
  if (!payload || !Array.isArray(payload.states)) return [];
  return payload.states
    .map((entry) => {
      const name = String(entry?.state || '').trim();
      const lgas = Array.isArray(entry?.lgas)
        ? entry.lgas
            .map((item) => ({
              name: String(item?.lga || '').trim(),
              count: Number.isFinite(item?.count) ? item.count : 0,
            }))
            .filter((item) => item.name)
        : [];
      return {
        name,
        count: Number.isFinite(entry?.count) ? entry.count : 0,
        lgas,
      };
    })
    .filter((entry) => entry.name);
}

/**
 * Produce State/LGA filter options from live location facets, falling back
 * to static supported states only when live data is unavailable or empty.
 * Keeps a currently selected state visible even if it has no live matches.
 */
export function buildLocationFilterOptions(
  liveLocations = [],
  fallbackStates = NIGERIAN_STATES,
  selectedState = ''
) {
  let options;
  if (Array.isArray(liveLocations) && liveLocations.length > 0) {
    options = liveLocations;
  } else {
    options = (fallbackStates || []).map((state) => ({
      name: state.name,
      count: null,
      lgas: (state.lgas || []).map((lga) => ({ name: lga, count: null })),
    }));
  }

  const trimmedSelected = String(selectedState || '').trim();
  if (trimmedSelected && !options.some((option) => option.name === trimmedSelected)) {
    return [
      { name: trimmedSelected, count: null, lgas: [] },
      ...options,
    ];
  }
  return options;
}

/**
 * Validate optional coordinate text inputs used by Submit and Edit forms.
 * Both blank is valid (coordinates are optional); one blank or invalid
 * values are errors so reports never store half a coordinate pair.
 */
export function validateCoordinateInput(latitude, longitude) {
  const errors = {};
  const latText =
    latitude === null || latitude === undefined ? '' : String(latitude).trim();
  const lngText =
    longitude === null || longitude === undefined ? '' : String(longitude).trim();
  const hasLat = latText !== '';
  const hasLng = lngText !== '';

  if (!hasLat && !hasLng) {
    return { isValid: true, coordinates: null, errors };
  }

  if (hasLat !== hasLng) {
    errors.coordinates = 'Enter both latitude and longitude, or leave both empty.';
    return { isValid: false, coordinates: null, errors };
  }

  const numericLat = Number(latText);
  const numericLng = Number(lngText);

  if (!Number.isFinite(numericLat) || numericLat < -90 || numericLat > 90) {
    errors.latitude = 'Enter a latitude between -90 and 90.';
  }
  if (!Number.isFinite(numericLng) || numericLng < -180 || numericLng > 180) {
    errors.longitude = 'Enter a longitude between -180 and 180.';
  }

  if (Object.keys(errors).length > 0) {
    return { isValid: false, coordinates: null, errors };
  }

  return {
    isValid: true,
    coordinates: { lat: numericLat, lng: numericLng },
    errors,
  };
}

/**
 * Return the canonical map centre for a state, or Nigeria's centre.
 */
export function getStateCenter(stateName) {
  const state = (NIGERIAN_STATES || []).find((item) => item.name === stateName);
  const coords = state ? normalizeCoordinates(state.center?.lat, state.center?.lng) : null;
  return coords || { ...DEFAULT_NIGERIA_CENTER };
}

/**
 * Format coordinates as a readable compass pair, e.g. "6.5954° N, 3.3532° E".
 */
export function formatCoordinates(coords) {
  const normalized = normalizeCoordinates(coords?.lat, coords?.lng);
  if (!normalized) return '';
  const latDir = normalized.lat >= 0 ? 'N' : 'S';
  const lngDir = normalized.lng >= 0 ? 'E' : 'W';
  return `${Math.abs(normalized.lat).toFixed(4)}° ${latDir}, ${Math.abs(
    normalized.lng
  ).toFixed(4)}° ${lngDir}`;
}
