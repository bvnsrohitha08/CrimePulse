const dns = require('dns');
const mongoose = require('mongoose');

/**
 * Configures Node.js DNS resolution for MongoDB Atlas SRV lookups.
 * Node.js c-ares DNS resolver queries SRV records directly via UDP/TCP.
 * On Windows systems with multiple adapters (e.g. Wi-Fi, virtual, loopback),
 * c-ares frequently initializes to ['127.0.0.1'], causing querySrv ECONNREFUSED
 * errors even when the Windows OS resolver works.
 *
 * This function:
 * 1. Honors user-specified DNS servers via process.env.DNS_SERVERS (comma-separated).
 * 2. Detects if active DNS servers only consist of loopback addresses ('127.0.0.1', '::1').
 * 3. Sets reliable fallback DNS servers (8.8.8.8, 1.1.1.1, 8.8.4.4) to ensure SRV resolution.
 */
const configureDNS = () => {
  try {
    if (process.env.DNS_SERVERS) {
      const customServers = process.env.DNS_SERVERS.split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (customServers.length > 0) {
        dns.setServers(customServers);
        return;
      }
    }

    const currentServers = dns.getServers();
    const isLoopbackOnly =
      !currentServers ||
      currentServers.length === 0 ||
      currentServers.every(
        (s) =>
          s === '127.0.0.1' ||
          s === '::1' ||
          s === 'localhost' ||
          s.startsWith('127.')
      );

    if (isLoopbackOnly) {
      dns.setServers(['8.8.8.8', '1.1.1.1', '8.8.4.4']);
    }
  } catch (err) {
    console.warn('⚠️ Could not configure DNS servers:', err.message);
  }
};

/**
 * Sanitizes MongoDB connection URI safely without exposing credentials.
 * Handles accidental angle brackets (<username> / <password>) and ensures target database name 'crimepulse'.
 * Validates that the URI starts with mongodb:// or mongodb+srv://.
 *
 * @param {string} rawUri
 * @returns {string} Sanitized connection URI
 */
const sanitizeURI = (rawUri) => {
  if (!rawUri || typeof rawUri !== 'string') return '';
  let uri = rawUri.trim();

  // Validate scheme: must begin with mongodb:// or mongodb+srv://
  if (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://')) {
    return '';
  }

  // Strip accidental angle brackets if left around username or password
  uri = uri.replace('://<', '://').replace('>:<', ':').replace('>@', '@');

  // Ensure target database name 'crimepulse' if unspecified before query parameters
  if (uri.includes('.mongodb.net/?')) {
    uri = uri.replace('.mongodb.net/?', '.mongodb.net/crimepulse?');
  } else if (uri.endsWith('.mongodb.net/')) {
    uri = uri + 'crimepulse';
  } else if (uri.endsWith('.mongodb.net')) {
    uri = uri + '/crimepulse';
  }

  return uri;
};

let isListenersRegistered = false;

/**
 * Registers Mongoose connection lifecycle listeners once.
 */
const registerConnectionEvents = () => {
  if (isListenersRegistered) return;
  isListenersRegistered = true;

  mongoose.connection.on('connected', () => {
    console.log('✅ MongoDB connection established [State: Connected]');
  });

  mongoose.connection.on('error', (err) => {
    console.error('❌ MongoDB Connection Event Error:', err.message);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('⚠️ MongoDB connection lost/disconnected. Mongoose will attempt reconnection if possible.');
  });

  mongoose.connection.on('reconnected', () => {
    console.log('🔄 MongoDB reconnected successfully.');
  });
};

/**
 * Logs safe, diagnostic error information without exposing credentials.
 */
const logDiagnosticError = (error) => {
  if (error.syscall === 'querySrv' || error.code === 'ECONNREFUSED' || (error.message && error.message.includes('querySrv'))) {
    console.error('❌ MongoDB DNS Resolution Error (querySrv ECONNREFUSED):');
    console.error('   Node.js c-ares DNS resolver could not resolve the Atlas SRV record.');
    try {
      console.error(`   Active DNS Servers: [${dns.getServers().join(', ')}]`);
    } catch (_) {}
    console.error('   💡 Fix: Add DNS_SERVERS=8.8.8.8,1.1.1.1 to backend/.env or configure your system DNS adapter.');
  } else if (
    error.name === 'MongoServerError' &&
    (error.code === 8000 || (error.message && (error.message.includes('Authentication failed') || error.message.includes('bad auth'))))
  ) {
    console.error('❌ MongoDB Authentication Failed:');
    console.error('   Database credentials rejected by MongoDB Atlas.');
    console.error('   💡 Fix: Verify database username and password in backend/.env MONGODB_URI.');
  } else if (
    error.name === 'MongoServerSelectionError' ||
    (error.message && error.message.includes('Server selection timed out'))
  ) {
    console.error('❌ MongoDB Server Selection Timeout:');
    console.error('   Could not establish a network connection to any MongoDB Atlas replica set node.');
    console.error('   💡 Fix: Check MongoDB Atlas "Network Access" -> IP Access List (ensure your current IP is allowed).');
    console.error('   💡 Also verify that local firewalls or outbound network rules permit port 27017.');
  } else {
    console.error(`❌ MongoDB Connection Error: ${error.message}`);
  }
};

/**
 * Connects to MongoDB Atlas database asynchronously using Mongoose.
 * Sanitizes logging to prevent exposing connection URI or credentials.
 * Automatically handles DNS server fallback if Windows loopback resolver is detected.
 */
const connectDB = async () => {
  configureDNS();
  registerConnectionEvents();

  const rawUri = process.env.MONGODB_URI;

  if (!rawUri || rawUri.includes('user_placeholder') || rawUri.includes('<username>')) {
    console.warn('⚠️ MongoDB Atlas URI is unconfigured or contains placeholders. Set a valid MONGODB_URI in backend/.env.');
    return false;
  }

  const sanitizedUri = sanitizeURI(rawUri);
  if (!sanitizedUri) {
    console.error('❌ Invalid MongoDB URI format. Connection URI must begin with "mongodb://" or "mongodb+srv://".');
    return false;
  }

  const rawTimeout = Number(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS);
  const serverSelectionTimeoutMS =
    Number.isInteger(rawTimeout) && rawTimeout >= 1000 && rawTimeout <= 60000
      ? rawTimeout
      : 10000;

  const options = {
    serverSelectionTimeoutMS,
    connectTimeoutMS: 10000
  };

  try {
    const conn = await mongoose.connect(sanitizedUri, options);
    console.log(`✅ MongoDB Connected: Host ${conn.connection.host} | Database: ${conn.connection.name}`);
    return true;
  } catch (error) {
    // If the error was a querySrv failure and explicit DNS was not set, retry with public DNS
    if (
      (error.code === 'ECONNREFUSED' || error.syscall === 'querySrv' || (error.message && error.message.includes('querySrv'))) &&
      !process.env.DNS_SERVERS
    ) {
      try {
        console.warn('⚠️ Initial SRV lookup failed. Retrying MongoDB connection with public DNS resolvers...');
        dns.setServers(['8.8.8.8', '1.1.1.1']);
        const conn = await mongoose.connect(sanitizedUri, options);
        console.log(`✅ MongoDB Connected on DNS retry: Host ${conn.connection.host} | Database: ${conn.connection.name}`);
        return true;
      } catch (retryError) {
        logDiagnosticError(retryError);
        return false;
      }
    }

    logDiagnosticError(error);
    return false;
  }
};

/**
 * Safely disconnects Mongoose connection.
 */
const disconnectDB = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
};

/**
 * Helper to check current Mongoose connection status.
 * Returns true if readyState === 1 (connected).
 */
const isDBConnected = () => {
  return mongoose.connection.readyState === 1;
};

module.exports = {
  connectDB,
  disconnectDB,
  isDBConnected,
  sanitizeURI,
  configureDNS
};
