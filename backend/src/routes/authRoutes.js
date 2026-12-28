const express = require('express');
const { register, login, getMe } = require('../controllers/authController');
const { authenticate } = require('../middleware/authMiddleware');
const { registerLimiter, loginLimiter } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

router.post('/auth/register', registerLimiter, register);
router.post('/auth/login', loginLimiter, login);
router.get('/auth/me', authenticate, getMe);

module.exports = router;
