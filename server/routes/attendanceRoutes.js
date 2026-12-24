// routes/attendanceRoutes.js
// Admin & Portal Attendance Management Routes

const express = require('express');
const router = express.Router();
const attendanceCtrl = require('../controllers/attendanceController');
const requireAuth = require('../middleware/auth');
const { requireAnyPermission } = require('../middleware/checkPermission');

const requireAttendanceView = requireAnyPermission([
  'p_attendance_view',
  'p_attendance_manage',
  'p_manage_leaves',
]);
const requireAttendanceManage = requireAnyPermission([
  'p_attendance_manage',
]);
const requireRosterView = requireAnyPermission([
  'p_roster_manage',
  'p_attendance_view',
  'p_attendance_manage',
  'p_manage_leaves',
]);
const requireRosterManage = requireAnyPermission([
  'p_roster_manage',
  'p_manage_leaves',
]);
const requireDoorLogsView = requireAnyPermission([
  'p_door_logs_view',
  'p_door_devices_manage',
]);
const requireDoorDevicesAdmin = requireAnyPermission([
  'p_door_devices_manage',
]);

// All attendance dashboard routes require authentication
router.use(requireAuth);

// 1. Get Daily Attendance Summary
router.get('/daily-summary', requireAttendanceView, attendanceCtrl.getDailySummary);

// 1.1 Get Monthly Attendance Matrix
router.get('/monthly-matrix', requireAttendanceView, attendanceCtrl.getMonthlyMatrix);

// 1.2 Get Own Attendance & Submit Late Reason (any authenticated employee)
router.get('/my-attendance', attendanceCtrl.getMyAttendance);
router.post('/my-attendance/:id/reason', attendanceCtrl.submitLateReason);

// 1.3 Missing Out-Punch Self-Service Requests (any authenticated employee)
router.get('/my-missing-out', attendanceCtrl.getMyMissingOut);
router.post('/my-missing-out/:summaryId/request', attendanceCtrl.submitMissingOutRequest);

// 2. Get Raw Punch Logs (Door Logs Read or Door Devices Admin)
router.get('/raw-logs', requireDoorLogsView, attendanceCtrl.getRawLogs);

// 3. Remote Door Unlock (STRICT: Door Devices Admin only — decoupled from leaves)
router.post('/remote-unlock', requireDoorDevicesAdmin, attendanceCtrl.remoteDoorUnlock);

// 4. List Connected Devices & Add Manual Device (STRICT: Door Devices Admin only)
router.get('/devices', requireDoorDevicesAdmin, attendanceCtrl.getDevices);
router.post('/devices', requireDoorDevicesAdmin, attendanceCtrl.addDevice);

// 4.1 Pending Unregistered Devices Approval Queue (STRICT: Door Devices Admin only)
router.get('/pending-devices', requireDoorDevicesAdmin, attendanceCtrl.getPendingDevices);
router.post('/pending-devices/:id/approve', requireDoorDevicesAdmin, attendanceCtrl.approvePendingDevice);
router.delete('/pending-devices/:id', requireDoorDevicesAdmin, attendanceCtrl.dismissPendingDevice);

// 5. Update Device Configuration (Access Only vs Attendance & Access)
router.patch('/devices/:id', requireDoorDevicesAdmin, attendanceCtrl.updateDeviceConfig);
router.delete('/devices/:id', requireDoorDevicesAdmin, attendanceCtrl.deleteDevice);

// 6. Send Device Command (Unlock, Reboot, Sync Users, Check)
router.post('/device-command', requireDoorDevicesAdmin, attendanceCtrl.sendDeviceCommand);

// 7. Manual Attendance Adjustment (Attendance Manage or legacy Leave Manage)
router.post('/adjust', requireAttendanceManage, attendanceCtrl.adjustAttendance);

// 8. Late Arrival Approvals (Leave Approver / Admin)
router.get('/late-approvals', attendanceCtrl.getLateApprovals);
router.post('/late-approvals/:id/approve', attendanceCtrl.approveLateArrival);

// 8.1 Missing Out-Punch Approvals (Leave Approver / Admin)
router.get('/missing-out-requests', attendanceCtrl.getMissingOutRequests);
router.post('/missing-out-requests/:id/review', attendanceCtrl.reviewMissingOutRequest);

// 9. Friday / Weekend Duty Roster Management (decoupled from attendance edits)
router.get('/weekend-duty-roster', requireRosterView, attendanceCtrl.getWeekendDutyRoster);
router.get('/weekend-duty-roster/history', requireRosterView, attendanceCtrl.getWeekendDutyRosterHistory);
router.put('/weekend-duty-roster', requireRosterManage, attendanceCtrl.saveWeekendDutyRoster);
router.put('/weekend-duty-roster/month', requireRosterManage, attendanceCtrl.saveMonthlyWeekendDutyRoster);
router.put('/weekend-duty-roster/notice-meta', requireRosterManage, attendanceCtrl.saveWeekendDutyNoticeMeta);
router.post('/weekend-duty-roster/copy', requireRosterManage, attendanceCtrl.copyWeekendDutyRoster);

module.exports = router;
