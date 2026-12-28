/**
 * Targeted Non-Destructive Tests for Phase 03.1 Smart Prediction Input System
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  filterOptions,
  applyStateSelection,
  applyDistrictSelection,
  getTargetYear,
  isPredictionSelectionValid,
} from '../src/utils/predictionSelection.js';
import { getAnalyticsMetadata, predictCrime } from '../src/services/apiService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`❌ FAIL: ${name} -> ${err.message}`);
    failed++;
  }
}

async function run() {
  console.log('--- PHASE 03.1 SMART PREDICTION INPUT TESTS ---\n');

  // 1. Case-insensitive search preserving exact dataset identifiers
  await test('1. Case-insensitive state & district search preserves exact NCRB identifiers', () => {
    const states = ['A & N ISLANDS', 'ANDHRA PRADESH', 'ARUNACHAL PRADESH', 'DELHI UT', 'MAHARASHTRA'];
    assert.deepEqual(filterOptions(states, 'andhra'), ['ANDHRA PRADESH']);
    assert.deepEqual(filterOptions(states, 'PRADESH'), ['ANDHRA PRADESH', 'ARUNACHAL PRADESH']);
    assert.deepEqual(filterOptions(states, '  delhi '), ['DELHI UT']);
    assert.deepEqual(filterOptions(states, 'nonexistent'), []);
    assert.deepEqual(filterOptions(states, ''), states);
  });

  // 2. Dependent selection resets (state -> resets district & year; district -> resets year)
  await test('2. Changing state resets district and year; changing district resets year', () => {
    const initial = { state: 'ANDHRA PRADESH', district: 'ADILABAD', year: '2011' };
    const afterState = applyStateSelection(initial, 'MAHARASHTRA');
    assert.deepEqual(afterState, { state: 'MAHARASHTRA', district: '', year: '' });

    const afterDistrict = applyDistrictSelection(initial, 'ANANTAPUR');
    assert.deepEqual(afterDistrict, { state: 'ANDHRA PRADESH', district: 'ANANTAPUR', year: '' });

    // Selecting the exact same state should not clear selections unnecessarily
    assert.deepEqual(applyStateSelection(initial, 'ANDHRA PRADESH'), initial);
  });

  // 3. Target year calculation
  await test('3. Target year computes Input Year + 1 accurately', () => {
    assert.equal(getTargetYear('2011'), 2012);
    assert.equal(getTargetYear(2012), 2013);
    assert.equal(getTargetYear(''), null);
    assert.equal(getTargetYear(null), null);
  });

  // 4. Invalid input prevention
  await test('4. Invalid or incomplete selections are rejected while valid historical triple passes', () => {
    const validStates = ['ANDHRA PRADESH', 'MAHARASHTRA'];
    const validDistricts = ['ADILABAD', 'ANANTAPUR'];
    const validYears = [2001, 2010, 2011, 2012];

    assert.equal(
      isPredictionSelectionValid({
        state: 'ANDHRA PRADESH',
        district: 'ADILABAD',
        year: '2011',
        validStates,
        validDistricts,
        validYears,
      }),
      true
    );

    // Reject missing year
    assert.equal(
      isPredictionSelectionValid({
        state: 'ANDHRA PRADESH',
        district: 'ADILABAD',
        year: '',
        validStates,
        validDistricts,
        validYears,
      }),
      false
    );

    // Reject year not available for district
    assert.equal(
      isPredictionSelectionValid({
        state: 'ANDHRA PRADESH',
        district: 'ADILABAD',
        year: '2005',
        validStates,
        validDistricts,
        validYears,
      }),
      false
    );

    // Reject district not in valid list (e.g. aggregate or unseen district)
    assert.equal(
      isPredictionSelectionValid({
        state: 'ANDHRA PRADESH',
        district: 'DELHI UT TOTAL',
        year: '2011',
        validStates,
        validDistricts,
        validYears,
      }),
      false
    );
  });

  // 5. Keyboard accessibility & ARIA combobox contract
  await test('5. SearchableSelect implements ARIA combobox & full keyboard navigation', () => {
    const src = fs.readFileSync(path.join(frontendRoot, 'src/components/ui/SearchableSelect.jsx'), 'utf8');
    for (const token of [
      'role="combobox"',
      'role="listbox"',
      'role="option"',
      'aria-expanded',
      'aria-activedescendant',
      "e.key === 'ArrowDown'",
      "e.key === 'ArrowUp'",
      "e.key === 'Enter'",
      "e.key === 'Escape'",
    ]) {
      assert.ok(src.includes(token), `Missing accessibility token: ${token}`);
    }
  });

  // 6. Predict.jsx race-condition guards, loading/error handling, and advisories
  await test('6. Predict.jsx includes stale-response guards, retry UI, and historical/duplicate advisories', () => {
    const src = fs.readFileSync(path.join(frontendRoot, 'src/pages/Predict.jsx'), 'utf8');
    assert.ok(src.includes('districtsReqIdRef') && src.includes('yearsReqIdRef'));
    assert.ok(src.includes('optionsError') && src.includes('loadStates'));
    assert.ok(src.includes('JAMMU & KASHMIR') && src.includes('RAILWAYS'));
    assert.ok(src.includes('disabled={isLoading || !isSelectionComplete}'));
  });

  // 7. API client query serialization & existing predictCrime contract compatibility
  await test('7. getAnalyticsMetadata supports state/district/prediction_only and predictCrime contract is preserved', async () => {
    const origFetch = global.fetch;
    const calls = [];
    global.fetch = async (url, opts) => {
      calls.push({ url, opts });
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          status: 'success',
          state: 'ANDHRA PRADESH',
          district: 'ADILABAD',
          input_year: 2011,
          target_year: 2012,
          predicted_crime: 'HURT/GREVIOUS HURT',
          confidence_percentage: 98.37,
          probabilities: [],
        }),
      };
    };

    try {
      await getAnalyticsMetadata({ prediction_only: true });
      await getAnalyticsMetadata({ state: 'ANDHRA PRADESH', district: 'ADILABAD', prediction_only: true });
      const pred = await predictCrime({ state: 'ANDHRA PRADESH', district: 'ADILABAD', year: 2011 });

      assert.ok(calls[0].url.endsWith('/analytics/metadata?prediction_only=true'));
      assert.ok(
        calls[1].url.includes('state=ANDHRA+PRADESH') &&
          calls[1].url.includes('district=ADILABAD') &&
          calls[1].url.includes('prediction_only=true')
      );
      assert.equal(pred.target_year, 2012);
      assert.equal(pred.predicted_crime, 'HURT/GREVIOUS HURT');
      assert.deepEqual(JSON.parse(calls[2].opts.body), {
        state: 'ANDHRA PRADESH',
        district: 'ADILABAD',
        year: 2011,
      });
    } finally {
      global.fetch = origFetch;
    }
  });

  console.log(`\n--- SUMMARY: ${passed} Passed | ${failed} Failed ---`);
  if (failed > 0) process.exit(1);
}

run();
