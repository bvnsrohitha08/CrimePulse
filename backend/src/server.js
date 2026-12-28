const path = require('path');
const dotenv = require('dotenv');

// Load environment configuration from .env before initializing application
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('./app');
const { connectDB, disconnectDB } = require('./config/db');

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  // Connect to MongoDB Atlas
  const dbConnected = await connectDB();

  // Start Express server
  const server = app.listen(PORT, () => {
    console.log(`🚀 CrimePulse Backend API Gateway running on port ${PORT}`);
    if (dbConnected) {
      console.log(`✅ System Status: ALL SYSTEMS OPERATIONAL (Database Connected)`);
    } else {
      console.warn(`⚠️ System Status: DEGRADED MODE (Database Disconnected)`);
      console.warn(`   Database-dependent endpoints (/api/auth, /api/crime/predict, /api/analysis) will return 503 until connection is restored.`);
    }
    console.log(`📍 Health Endpoint: http://127.0.0.1:${PORT}/api/health`);
    console.log(`📍 Database Health Endpoint: http://127.0.0.1:${PORT}/api/health/db`);
    console.log(`📍 Analytics Gateway: http://127.0.0.1:${PORT}/api/analytics/metadata`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n❌ Error: Port ${PORT} is already in use by another process.`);
      console.error(`💡 To find and terminate the process holding port ${PORT} in Windows PowerShell, run:`);
      console.error(`   Get-NetTCPConnection -LocalPort ${PORT} | Select-Object OwningProcess`);
      console.error(`   Stop-Process -Id <PID> -Force\n`);
      process.exit(1);
    } else {
      console.error(`\n❌ Server startup error:`, err);
      process.exit(1);
    }
  });

  const handleShutdown = async (signal) => {
    console.log(`\n🛑 Received ${signal}. Shutting down CrimePulse Backend gracefully...`);
    server.close(async () => {
      console.log('🔒 Express HTTP server closed.');
      try {
        await disconnectDB();
        console.log('🔒 MongoDB connection closed.');
      } catch (err) {
        console.error('Error closing MongoDB connection:', err.message);
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', () => handleShutdown('SIGINT'));
  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
};

startServer();

