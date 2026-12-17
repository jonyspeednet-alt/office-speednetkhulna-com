const express = require('express');
const rateLimit = require('express-rate-limit');
const authMiddleware = require('../middleware/auth');
const {
  getSystemLogs,
  getAuditLogDetail,
  updateErrorStatus,
  getSystemAnalytics,
  exportSystemLogsData,
  reportClientError,
} = require('../controllers/systemLogController');
const { requirePermission } = require('../middleware/checkPermission');

const router = express.Router();

const clientErrorLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  validate: false,
  standardHeaders: true,
  legacyHeaders: false,
});

router.get('/', authMiddleware, requirePermission('audit.system_logs.view'), getSystemLogs);
router.get('/analytics', authMiddleware, requirePermission('audit.system_logs.view'), getSystemAnalytics);
router.get('/export', authMiddleware, requirePermission('audit.system_logs.view'), exportSystemLogsData);
router.get('/audit/:id', authMiddleware, requirePermission('audit.system_logs.view'), getAuditLogDetail);
router.patch('/errors/:id/status', authMiddleware, requirePermission('audit.system_logs.view'), updateErrorStatus);
router.post('/client-error', authMiddleware, clientErrorLimiter, reportClientError);

module.exports = router;
