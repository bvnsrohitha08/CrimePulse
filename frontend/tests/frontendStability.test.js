/**
 * Targeted Non-Destructive Frontend Stability & Regression Tests (Phase 02.4)
 * Uses mocked fetch and pure module imports. Does NOT touch MongoDB or browsers.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildTrendsFilterKey,
  buildDistributionFilterKey,
  shouldAutoFetchTab,
  filterSelectableDistricts,
} from '../src/utils/analyticsState.js';
import {
  apiFetch,
  ApiError,
  isSessionExpiredError,
  setUnauthorizedSessionHandler,
  getAnalyticsMetadata,
  getAnalyticsCategoryDistribution,
} from '../src/services/apiService.js';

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
  console.log('--- PHASE 02.4 TARGETED FRONTEND STABILITY TESTS ---\n');

  // 1. Failed analytics requests do not trigger infinite retries
  await test('1. Failed analytics request prevents automatic retry loop', () => {
    const key = buildTrendsFilterKey({ startYear: 2001, endYear: 2012, state: '', district: '', category: 'TOTAL IPC CRIMES' });
    assert.equal(
      shouldAutoFetchTab({
        hasMetadata: true,
        cachedKey: null,
        targetKey: key,
        isLoading: false,
        hasError: true,
      }),
      false
    );
  });

  // 2. Explicit retry / fresh state allows fetching
  await test('2. Clearing error allows fresh fetch on tab or explicit retry', () => {
    const key = buildTrendsFilterKey({ startYear: 2001, endYear: 2012, state: 'KERALA', district: '', category: 'THEFT' });
    assert.equal(
      shouldAutoFetchTab({
        hasMetadata: true,
        cachedKey: null,
        targetKey: key,
        isLoading: false,
        hasError: false,
      }),
      true
    );
    // Already loading prevents duplicate concurrent fetch
    assert.equal(
      shouldAutoFetchTab({
        hasMetadata: true,
        cachedKey: null,
        targetKey: key,
        isLoading: true,
        hasError: false,
      }),
      false
    );
  });

  // 3. Expired authenticated session (401 UNAUTHORIZED) triggers centralized handler once
  await test('3. Genuine 401 UNAUTHORIZED on protected route invokes unauthorizedSessionHandler', async () => {
    const origFetch = global.fetch;
    let handlerCalls = 0;
    setUnauthorizedSessionHandler(() => {
      handlerCalls++;
    });

    global.fetch = async () => ({
      ok: false,
      status: 401,
      headers: { get: () => 'application/json' },
      json: async () => ({ error: 'UNAUTHORIZED', message: 'Invalid or expired authentication token.' }),
    });

    try {
      await assert.rejects(
        () => apiFetch('http://localhost:5000/api/analytics/metadata', { token: 'expired.jwt.token' }),
        (err) => err instanceof ApiError && err.status === 401 && err.code === 'UNAUTHORIZED'
      );
      assert.equal(handlerCalls, 1);
    } finally {
      setUnauthorizedSessionHandler(null);
      global.fetch = origFetch;
    }
  });

  // 4. Non-auth errors & login 401 & internal ML auth errors never trigger session logout
  await test('4. Non-session errors (login 401, ML 401, 403, 429, 503, 504, network 0) do NOT log user out', () => {
    assert.equal(
      isSessionExpiredError(new ApiError('Invalid credentials', 401, 'INVALID_CREDENTIALS'), 'http://localhost:5000/api/auth/login', true),
      false
    );
    assert.equal(
      isSessionExpiredError(new ApiError('ML auth error', 401, 'ML_AUTH_MISCONFIGURED'), 'http://localhost:5000/api/analytics/trends', true),
      false
    );
    assert.equal(
      isSessionExpiredError(new ApiError('Forbidden', 403, 'CORS_ORIGIN_DENIED'), 'http://localhost:5000/api/analytics/trends', true),
      false
    );
    assert.equal(
      isSessionExpiredError(new ApiError('Rate limited', 429, 'RATE_LIMIT_EXCEEDED'), 'http://localhost:5000/api/crime/predict', true),
      false
    );
    assert.equal(
      isSessionExpiredError(new ApiError('DB unavailable', 503, 'DATABASE_UNAVAILABLE'), 'http://localhost:5000/api/analysis', true),
      false
    );
    assert.equal(
      isSessionExpiredError(new ApiError('Timeout', 504, 'TIMEOUT'), 'http://localhost:5000/api/crime/predict', true),
      false
    );
    assert.equal(
      isSessionExpiredError(new ApiError('Network', 0, 'NETWORK_ERROR'), 'http://localhost:5000/api/analytics/metadata', true),
      false
    );
  });

  // 5. Filter changes invalidate cached keys for inactive tabs
  await test('5. Filter change produces distinct cache key triggering lazy refresh on tab switch', () => {
    const k1 = buildDistributionFilterKey(2012, { state: 'MAHARASHTRA', district: '' }, false);
    const k2 = buildDistributionFilterKey(2012, { state: 'KERALA', district: '' }, false);
    const k3 = buildDistributionFilterKey(2012, { state: 'KERALA', district: '' }, true);
    assert.notEqual(k1, k2);
    assert.notEqual(k2, k3);
    assert.equal(
      shouldAutoFetchTab({ hasMetadata: true, cachedKey: k1, targetKey: k2, isLoading: false, hasError: false }),
      true
    );
    assert.equal(
      shouldAutoFetchTab({ hasMetadata: true, cachedKey: k2, targetKey: k2, isLoading: false, hasError: false }),
      false
    );
  });

  // 6. Race-condition guards present in Analytics.jsx and AnalysisDetailModal.jsx
  await test('6. Monotonic request-ID race-condition guards exist in Analytics and AnalysisDetailModal', () => {
    const analyticsSrc = fs.readFileSync(path.join(frontendRoot, 'src/pages/Analytics.jsx'), 'utf8');
    const modalSrc = fs.readFileSync(path.join(frontendRoot, 'src/components/AnalysisDetailModal.jsx'), 'utf8');
    assert.ok(analyticsSrc.includes('trendsReqIdRef') && analyticsSrc.includes('distReqIdRef'));
    assert.ok(modalSrc.includes('requestIdRef') && modalSrc.includes('setIsLoading(true)') && modalSrc.includes('setRecord(null)'));
  });

  // 7. Corrected Phase 02.3 metadata & aggregate district filtering
  await test('7. Aggregate districts (DELHI UT TOTAL) excluded defensively from selectable districts', () => {
    const filtered = filterSelectableDistricts(
      ['CENTRAL', 'DELHI UT TOTAL', 'NEW DELHI', 'SOUTH'],
      ['DELHI UT TOTAL']
    );
    assert.deepEqual(filtered, ['CENTRAL', 'NEW DELHI', 'SOUTH']);
  });

  // 8. CategoryDistributionSection and Analytics consume Phase 02.3 metadata fields
  await test('8. Frontend analytics components consume calculated_category_total, reported_total_ipc_crimes, and dataset_info', () => {
    const distSrc = fs.readFileSync(
      path.join(frontendRoot, 'src/components/analytics/CategoryDistributionSection.jsx'),
      'utf8'
    );
    const analyticsSrc = fs.readFileSync(path.join(frontendRoot, 'src/pages/Analytics.jsx'), 'utf8');
    assert.ok(distSrc.includes('calculated_category_total'));
    assert.ok(distSrc.includes('reported_total_ipc_crimes'));
    assert.ok(analyticsSrc.includes('metadata?.dataset_info'));
  });

  // 9. Route protection & Vercel SPA fallback config
  await test('9. ProtectedRoute preserved and frontend/vercel.json configures SPA rewrite', () => {
    const appSrc = fs.readFileSync(path.join(frontendRoot, 'src/App.jsx'), 'utf8');
    assert.ok(appSrc.includes('<ProtectedRoute>'));
    const vercelCfg = JSON.parse(fs.readFileSync(path.join(frontendRoot, 'vercel.json'), 'utf8'));
    assert.ok(Array.isArray(vercelCfg.rewrites) && vercelCfg.rewrites.length > 0);
    assert.equal(vercelCfg.rewrites[0].destination, '/index.html');
  });

  // 10. Existing API contracts preserved (metadata & category-distribution query serialization)
  await test('10. Existing frontend API client contracts remain compatible', async () => {
    const origFetch = global.fetch;
    const requestedUrls = [];
    global.fetch = async (url) => {
      requestedUrls.push(url);
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ ok: true }),
      };
    };
    try {
      await getAnalyticsMetadata({ state: 'DELHI UT' });
      await getAnalyticsCategoryDistribution({ year: 2012, state: 'MAHARASHTRA', include_summaries: true });
      assert.ok(requestedUrls[0].endsWith('/analytics/metadata?state=DELHI%20UT'));
      assert.ok(requestedUrls[1].includes('year=2012') && requestedUrls[1].includes('include_summaries=true'));
    } finally {
      global.fetch = origFetch;
    }
  });

  console.log(`\n--- SUMMARY: ${passed} Passed | ${failed} Failed ---`);
  if (failed > 0) process.exit(1);
}

run();
