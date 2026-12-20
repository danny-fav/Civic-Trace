import test from 'node:test';
import assert from 'node:assert/strict';
import { NIGERIAN_STATES } from './civicConstants.js';
import {
  normalizeCoordinates,
  getReportCoordinates,
  buildMapMarkers,
  splitReportsByCoordinates,
  clusterMapMarkers,
  boundsFromMarkers,
  buildBboxString,
  buildMapMarkersParams,
  mapLocationsFromApi,
  buildLocationFilterOptions,
  validateCoordinateInput,
  getStateCenter,
  formatCoordinates,
} from './mapLogic.js';

test('normalizeCoordinates accepts finite valid WGS84 pairs and rejects bad values', () => {
  assert.deepEqual(normalizeCoordinates(6.5954, 3.3532), { lat: 6.5954, lng: 3.3532 });
  assert.deepEqual(normalizeCoordinates('6.5', '3.3'), { lat: 6.5, lng: 3.3 });
  assert.deepEqual(normalizeCoordinates(0, 0), { lat: 0, lng: 0 });
  assert.deepEqual(normalizeCoordinates(-33.9, 151.2), { lat: -33.9, lng: 151.2 });

  assert.equal(normalizeCoordinates(null, 3.3), null);
  assert.equal(normalizeCoordinates(6.5, undefined), null);
  assert.equal(normalizeCoordinates('', 3.3), null);
  assert.equal(normalizeCoordinates(91, 3.3), null);
  assert.equal(normalizeCoordinates(-91, 3.3), null);
  assert.equal(normalizeCoordinates(6.5, 181), null);
  assert.equal(normalizeCoordinates(6.5, -181), null);
  assert.equal(normalizeCoordinates('abc', 3.3), null);
  assert.equal(normalizeCoordinates(NaN, 3.3), null);
  assert.equal(normalizeCoordinates(true, 3.3), null);
});

test('getReportCoordinates reads mapped coordinates and raw latitude/longitude', () => {
  assert.deepEqual(getReportCoordinates({ coordinates: { lat: 6.6, lng: 3.3 } }), {
    lat: 6.6,
    lng: 3.3,
  });
  assert.deepEqual(getReportCoordinates({ latitude: 9.07, longitude: 7.39 }), {
    lat: 9.07,
    lng: 7.39,
  });
  assert.equal(getReportCoordinates({ coordinates: null }), null);
  assert.equal(getReportCoordinates({ coordinates: { lat: 6.6, lng: null } }), null);
  assert.equal(getReportCoordinates(null), null);
});

test('buildMapMarkers skips reports without valid coordinates', () => {
  const reports = [
    { id: 1, coordinates: { lat: 6.5, lng: 3.3 } },
    { id: 2, coordinates: null },
    { id: 3, coordinates: { lat: 999, lng: 3.3 } },
    { id: 4, latitude: 9.1, longitude: 7.4 },
  ];
  const markers = buildMapMarkers(reports);
  assert.deepEqual(
    markers.map((m) => [m.id, m.lat, m.lng]),
    [
      [1, 6.5, 3.3],
      [4, 9.1, 7.4],
    ]
  );
  assert.equal(markers[0].report, reports[0]);
  assert.deepEqual(buildMapMarkers(null), []);
});

test('splitReportsByCoordinates separates plotted and missing reports', () => {
  const reports = [
    { id: 1, coordinates: { lat: 6.5, lng: 3.3 } },
    { id: 2, coordinates: null },
    { id: 3, coordinates: { lat: 9.1, lng: 7.4 } },
    { id: 4 },
  ];
  const { plotted, missing } = splitReportsByCoordinates(reports);
  assert.deepEqual(plotted.map((r) => r.id), [1, 3]);
  assert.deepEqual(missing.map((r) => r.id), [2, 4]);
});

test('clusterMapMarkers groups nearby markers and keeps distant ones separate', () => {
  const markers = [
    { id: 1, lat: 6.5244, lng: 3.3792 },
    { id: 2, lat: 6.5246, lng: 3.3794 },
    { id: 3, lat: 9.0765, lng: 7.3986 },
  ];
  const clusters = clusterMapMarkers(markers, { zoom: 10, cellSize: 64 });
  assert.equal(clusters.length, 2);
  const big = clusters.find((c) => c.count === 2);
  assert.ok(big);
  assert.deepEqual(big.markerIds, [1, 2]);
  assert.equal(big.id, 'cluster-1-2-2');
  assert.ok(Math.abs(big.lat - 6.5245) < 0.00001);
  assert.ok(Math.abs(big.lng - 3.3793) < 0.00001);

  const single = clusters.find((c) => c.count === 1);
  assert.equal(single.id, 'marker-3');
  assert.deepEqual(single.markerIds, [3]);
});

test('clusterMapMarkers is deterministic regardless of marker input order', () => {
  const a = [
    { id: 10, lat: 6.5, lng: 3.3 },
    { id: 2, lat: 6.5, lng: 3.3 },
    { id: 1, lat: 9.1, lng: 7.4 },
  ];
  const b = [a[2], a[0], a[1]];
  assert.deepEqual(clusterMapMarkers(a, { zoom: 8 }), clusterMapMarkers(b, { zoom: 8 }));
});

test('clusterMapMarkers separates markers at higher zoom and ignores invalid', () => {
  const markers = [
    { id: 1, lat: 6.5, lng: 3.3 },
    { id: 2, lat: 6.503, lng: 3.303 },
    { id: 3, lat: null, lng: 3.3 },
  ];
  const low = clusterMapMarkers(markers, { zoom: 6, cellSize: 16 });
  const high = clusterMapMarkers(markers, { zoom: 16, cellSize: 16 });
  assert.equal(low.length, 1);
  assert.equal(low[0].count, 2);
  assert.equal(high.length, 2);
  assert.equal(high.every((c) => c.count === 1), true);
});

test('boundsFromMarkers computes south/west/north/east bounds', () => {
  const bounds = boundsFromMarkers([
    { lat: 6.4, lng: 3.2 },
    { lat: 9.1, lng: 7.4 },
    { lat: 7.1, lng: 3.9 },
  ]);
  assert.deepEqual(bounds, [
    [6.4, 3.2],
    [9.1, 7.4],
  ]);
  assert.equal(boundsFromMarkers([]), null);
  assert.equal(boundsFromMarkers([{ lat: null, lng: null }]), null);
});

test('buildBboxString supports array, object, and Leaflet-like bounds', () => {
  const arrayBounds = [
    [6.4, 3.2],
    [9.1, 7.4],
  ];
  assert.equal(buildBboxString(arrayBounds), '3.200000,6.400000,7.400000,9.100000');
  assert.equal(
    buildBboxString({ south: 6.4, west: 3.2, north: 9.1, east: 7.4 }),
    '3.200000,6.400000,7.400000,9.100000'
  );
  const leafletLike = {
    getSouth: () => 6.4,
    getWest: () => 3.2,
    getNorth: () => 9.1,
    getEast: () => 7.4,
  };
  assert.equal(
    buildBboxString(leafletLike),
    '3.200000,6.400000,7.400000,9.100000'
  );

  assert.equal(buildBboxString([[6, 3], [6, 3]]), null);
  assert.equal(buildBboxString([[9, 3], [6, 3]]), null);
  assert.equal(buildBboxString([[6, 9], [9, 3]]), null);
  assert.equal(buildBboxString([[6, 3], [95, 7]]), null);
  assert.equal(buildBboxString(null), null);
  assert.equal(buildBboxString({}), null);
});

test('buildMapMarkersParams maps filters, bbox, and limit', () => {
  const params = buildMapMarkersParams(
    { search: '  pothole ', category: 'roads', status: 'Submitted', state: 'Lagos State', lga: 'Ikeja' },
    { bbox: { south: 6.2, west: 3.0, north: 6.9, east: 3.8 }, limit: 250 }
  );
  assert.deepEqual(params, {
    search: 'pothole',
    category: 'roads',
    status: 'Submitted',
    state: 'Lagos State',
    lga: 'Ikeja',
    bbox: '3.000000,6.200000,3.800000,6.900000',
    limit: '250',
  });
  assert.deepEqual(buildMapMarkersParams({ search: '   ' }), {});
  assert.deepEqual(buildMapMarkersParams({}, { limit: 0, bbox: '1,2,3,4' }), {
    bbox: '1,2,3,4',
  });
});

test('mapLocationsFromApi and buildLocationFilterOptions drive options from live data', () => {
  const live = mapLocationsFromApi({
    count: 4,
    states: [
      {
        state: 'Lagos State',
        count: 3,
        lgas: [
          { lga: 'Ikeja', count: 2 },
          { lga: 'Surulere', count: 1 },
        ],
      },
      { state: 'FCT Abuja', count: 1, lgas: [{ lga: 'Bwari', count: 1 }] },
    ],
  });
  assert.deepEqual(live, [
    {
      name: 'Lagos State',
      count: 3,
      lgas: [
        { name: 'Ikeja', count: 2 },
        { name: 'Surulere', count: 1 },
      ],
    },
    { name: 'FCT Abuja', count: 1, lgas: [{ name: 'Bwari', count: 1 }] },
  ]);

  const liveOptions = buildLocationFilterOptions(live);
  assert.equal(liveOptions.length, 2);
  assert.equal(liveOptions[0].lgas[0].name, 'Ikeja');

  const fallback = buildLocationFilterOptions([], NIGERIAN_STATES);
  assert.ok(fallback.length >= 6);
  assert.equal(fallback[0].name, NIGERIAN_STATES[0].name);
  assert.equal(fallback[0].count, null);
  assert.equal(fallback[0].lgas[0].name, NIGERIAN_STATES[0].lgas[0]);
  assert.equal(fallback[0].lgas[0].count, null);

  const preserved = buildLocationFilterOptions(live, NIGERIAN_STATES, 'Kano State');
  assert.equal(preserved.length, 3);
  assert.equal(preserved[0].name, 'Kano State');
  assert.equal(preserved[0].count, null);

  assert.deepEqual(mapLocationsFromApi(null), []);
  assert.deepEqual(mapLocationsFromApi({ states: 'bad' }), []);
});

test('validateCoordinateInput allows blank pairs and validates ranges', () => {
  assert.deepEqual(validateCoordinateInput('', ''), {
    isValid: true,
    coordinates: null,
    errors: {},
  });
  assert.deepEqual(validateCoordinateInput(null, undefined), {
    isValid: true,
    coordinates: null,
    errors: {},
  });
  assert.deepEqual(validateCoordinateInput('6.5', '3.3'), {
    isValid: true,
    coordinates: { lat: 6.5, lng: 3.3 },
    errors: {},
  });

  const onlyOne = validateCoordinateInput('6.5', '');
  assert.equal(onlyOne.isValid, false);
  assert.ok(onlyOne.errors.coordinates);

  const onlyLng = validateCoordinateInput('', '3.3');
  assert.equal(onlyLng.isValid, false);
  assert.ok(onlyLng.errors.coordinates);

  const badLat = validateCoordinateInput('91', '3.3');
  assert.equal(badLat.isValid, false);
  assert.ok(badLat.errors.latitude);

  const badLng = validateCoordinateInput('6.5', '-181');
  assert.equal(badLng.isValid, false);
  assert.ok(badLng.errors.longitude);

  const nonNumeric = validateCoordinateInput('abc', '3.3');
  assert.equal(nonNumeric.isValid, false);
  assert.ok(nonNumeric.errors.latitude);
});

test('getStateCenter returns state centre or Nigeria default', () => {
  const lagos = getStateCenter('Lagos State');
  assert.deepEqual(lagos, { lat: 6.5244, lng: 3.3792 });
  const unknown = getStateCenter('Unknown State');
  assert.ok(Number.isFinite(unknown.lat));
  assert.ok(Number.isFinite(unknown.lng));
});

test('formatCoordinates renders compass coordinates', () => {
  assert.equal(formatCoordinates({ lat: 6.5954, lng: 3.3532 }), '6.5954° N, 3.3532° E');
  assert.equal(formatCoordinates({ lat: -1.5, lng: -2.25 }), '1.5000° S, 2.2500° W');
  assert.equal(formatCoordinates(null), '');
  assert.equal(formatCoordinates({ lat: null, lng: 3 }), '');
});
