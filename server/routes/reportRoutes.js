const express = require('express');
const router = express.Router();
const reportController = require('../controllers/reportController');
const authMiddleware = require('../middleware/auth');
const { requireAnyPermission } = require('../middleware/checkPermission');

const requireLeaveReportView = requireAnyPermission([
  'reports.view',
  'p_reports',
  'attendance.view',
  'p_attendance_view',
  'attendance.manage',
  'p_attendance_manage',
  'leave.manage',
  'p_manage_leaves',
]);

// Route: GET /api/reports/leave-summary
router.get('/leave-summary', authMiddleware, requireLeaveReportView, reportController.getLeaveSummaryReport);

module.exports = router;
