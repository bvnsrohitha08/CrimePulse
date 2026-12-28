/**
 * Phase 03.7 Targeted Verification Suite for India Historical Crime Heatmap.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GEO_TO_NCRB_STATE_MAP,
  HEATMAP_UNAVAILABLE_FILL,
  HEATMAP_COLOR_PALETTE,
  resolveNcrbStateName,
  getSequentialChoroplethColor,
  buildColorLegendStops,
  mapRegionsWithHeatmapData,
} from '../src/utils/heatmapUtils.js';
import { buildHeatmapFilterKey } from '../src/utils/analyticsState.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mapJsonPath = path.resolve(__dirname, '../src/data/indiaStates2011.json');
const indiaMap = JSON.parse(fs.readFileSync(mapJsonPath, 'utf-8'));

// 1. Verify all 35 historical 2011 regions map 1:1 with zero unmatched boundaries
assert.equal(indiaMap.regions.length, 35, 'Expected 35 historical 2011 States & UTs');
const mappedAll = indiaMap.regions.map((r) => resolveNcrbStateName(r.geoName));
assert.ok(mappedAll.every(Boolean), 'All 35 2011 map boundaries must map to NCRB states');
assert.equal(new Set(mappedAll).size, 35, 'All 35 mapped NCRB states must be unique');

// Check specific historical boundary names
assert.equal(resolveNcrbStateName('Andhra Pradesh'), 'ANDHRA PRADESH');
assert.equal(resolveNcrbStateName('Jammu and Kashmir'), 'JAMMU & KASHMIR');
assert.equal(resolveNcrbStateName('Dadra and Nagar Haveli'), 'D & N HAVELI');
assert.equal(resolveNcrbStateName('Daman and Diu'), 'DAMAN & DIU');
assert.equal(resolveNcrbStateName('Odisha'), 'ODISHA');
assert.equal(resolveNcrbStateName('Uttarakhand'), 'UTTARAKHAND');
assert.equal(resolveNcrbStateName('Delhi'), 'DELHI UT');
assert.equal(resolveNcrbStateName('Andaman and Nicobar'), 'A & N ISLANDS');
assert.equal(resolveNcrbStateName('Telangana'), null, 'Modern post-2014 state must not silently map');
assert.ok(indiaMap.metadata.license.includes('CC BY 4.0'), 'Map geometry must carry CC BY 4.0 license');
assert.ok(!JSON.stringify(indiaMap.metadata).toLowerCase().includes('gadm'), 'GADM geometry must not be present');
console.log('PASS 1: All 35 historical 2011 map boundaries map 1:1 to exact NCRB STATE/UT identifiers');

// 2. Verify missing data & unmatched regions are never treated as zero
const sampleStates = [
  { state: 'ANDHRA PRADESH', total_count: 2018981, observed_years: 12, average_annual_count: 168248.42 },
  { state: 'SIKKIM', total_count: 7000, observed_years: 12, average_annual_count: 583.33 },
  { state: 'UNKNOWN_FUTURE_STATE', total_count: 999, observed_years: 1, average_annual_count: 999 },
];
const joined = mapRegionsWithHeatmapData(
  [...indiaMap.regions, { id: 999, geoName: 'Unmapped Test Region', d: '' }],
  sampleStates,
  'total'
);
assert.deepEqual(joined.unmatchedGeoRegions, ['Unmapped Test Region']);
assert.deepEqual(joined.unmatchedDataStates, ['UNKNOWN_FUTURE_STATE']);
const goa = joined.mappedRegions.find((r) => r.ncrbState === 'GOA');
assert.equal(goa.metricValue, null, 'Missing state data must remain null, never 0');
assert.equal(
  getSequentialChoroplethColor(goa.metricValue, joined.minValue, joined.maxValue),
  HEATMAP_UNAVAILABLE_FILL
);
console.log('PASS 2: Missing observations remain null (neutral unavailable fill) and unmatched regions are explicitly reported');

// 3. Verify sequential color scale & legend consistency
assert.equal(getSequentialChoroplethColor(7000, 7000, 2018981), HEATMAP_COLOR_PALETTE[0]);
assert.equal(
  getSequentialChoroplethColor(2018981, 7000, 2018981),
  HEATMAP_COLOR_PALETTE[HEATMAP_COLOR_PALETTE.length - 1]
);
const stops = buildColorLegendStops(7000, 2018981);
assert.equal(stops.length, HEATMAP_COLOR_PALETTE.length);
assert.equal(stops[0].startVal, 7000);
assert.equal(stops[stops.length - 1].endVal, 2018981);
console.log('PASS 3: Sequential color scale and numerical legend stops are consistent');

// 4. Verify heatmap cache key stability (independent of client-side state highlight)
const key1 = buildHeatmapFilterKey({ startYear: 2001, endYear: 2012, category: 'THEFT', state: 'GOA' });
const key2 = buildHeatmapFilterKey({ startYear: 2001, endYear: 2012, category: 'THEFT', state: 'KERALA' });
const key3 = buildHeatmapFilterKey({ startYear: 2008, endYear: 2012, category: 'THEFT', state: 'KERALA' });
assert.equal(key1, key2, 'State selection should not invalidate national heatmap API cache');
assert.notEqual(key2, key3, 'Year range change must invalidate heatmap cache');
console.log('PASS 4: Heatmap filter-key cache invalidation works cleanly');

console.log('\nALL 4/4 FRONTEND HEATMAP TESTS PASSED.');
