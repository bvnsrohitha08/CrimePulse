const path = require('path');
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const mongoose = require('mongoose');
const { sanitizeURI, configureDNS } = require('../src/config/db');
const User = require('../src/models/User');
const Analysis = require('../src/models/Analysis');

const TEST_USER_EMAIL_REGEX =
  '^(frontend\\.auth|predict\\.analyst|history\\.analyst|analyst_test_|browser_qa|crud\\.test\\.)';

/**
 * Extracts the database name from a MongoDB URI without exposing credentials.
 * @param {string} uri
 * @returns {string}
 */
function extractDatabaseName(uri) {
  try {
    const parsed = new URL(uri);
    return (parsed.pathname || '').replace(/^\/+/, '').trim();
  } catch {
    return '';
  }
}

async function clean() {
  // 1. Refuse execution in production environments
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    console.error('❌ Refusing to run destructive test cleanup when NODE_ENV=production.');
    process.exit(1);
  }

  // 2. Require explicit authorization for destructive cleanup
  if (process.env.ALLOW_DESTRUCTIVE_TEST_CLEANUP !== 'true') {
    console.error(
      '❌ Destructive test cleanup requires explicit authorization: set ALLOW_DESTRUCTIVE_TEST_CLEANUP=true.'
    );
    process.exit(1);
  }

  // 3. Require an explicitly configured dedicated test database URI (never fall back to MONGODB_URI)
  const rawTestUri = process.env.TEST_MONGODB_URI;
  if (!rawTestUri || typeof rawTestUri !== 'string' || !rawTestUri.trim()) {
    console.error(
      '❌ Refusing cleanup: TEST_MONGODB_URI must be explicitly configured for a dedicated test database.'
    );
    process.exit(1);
  }

  const sanitizedUri = sanitizeURI(rawTestUri);
  if (!sanitizedUri) {
    console.error('❌ Refusing cleanup: TEST_MONGODB_URI has an invalid MongoDB URI format.');
    process.exit(1);
  }

  // 4. Verify the target database is explicitly identified as a test database
  const dbName = extractDatabaseName(sanitizedUri);
  if (!dbName || !dbName.toLowerCase().includes('test')) {
    console.error(
      '❌ Refusing cleanup: target database name is missing or does not explicitly identify a test database.'
    );
    process.exit(1);
  }

  configureDNS();

  try {
    await mongoose.connect(sanitizedUri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 10000
    });

    const connectedDbName = mongoose.connection.name || '';
    if (!connectedDbName || !connectedDbName.toLowerCase().includes('test')) {
      console.error('❌ Refusing cleanup: connected database is not an identified test database.');
      process.exit(1);
    }

    const testUsers = await User.find({
      email: { $regex: TEST_USER_EMAIL_REGEX }
    });
    const testUserIds = testUsers.map((u) => u._id);

    if (testUserIds.length > 0) {
      await Analysis.deleteMany({ userId: { $in: testUserIds } });
      await User.deleteMany({ _id: { $in: testUserIds } });
    }
  } catch (err) {
    // Graceful error exit without printing credentials or connection strings
    console.error('❌ Test cleanup aborted due to a database error.');
    process.exit(1);
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }

  process.exit(0);
}

clean().catch(() => process.exit(1));
