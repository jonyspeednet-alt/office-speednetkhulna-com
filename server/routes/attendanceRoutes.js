// routes/attendanceRoutes.js
// Admin & Portal Attendance Management Routes

const express = require('express');
const router = express.Router();
const attendanceCtrl = require('../controllers/attendanceController');
const requireAuth = require('../middleware/auth');
const { requireAnyPermission } = require('../middleware/checkPermission');

const requireAttendanceAdmin = requireAnyPermission(['p_manage_leaves']);
const requireAttendanceView = requireAnyPermission(['p_attendance_view', 'p_manage_leaves']);
const requireDoorLogsView = requireAnyPermission(['p_door_logs_view', 'p_manage_leaves']);

// All attendance dashboard routes require authentication
router.use(requireAuth);

// 1. Get Daily Attendance Summary
router.get('/daily-summary', requireAttendanceView, attendanceCtrl.getDailySummary);

// 1.1 Get Monthly Attendance Matrix
router.get('/monthly-matrix', requireAttendanceView, attendanceCtrl.getMonthlyMatrix);

// 1.2 Get Own Attendance & Submit Late Reason (any authenticated employee)
router.get('/my-attendance', attendanceCtrl.getMyAttendance);
router.post('/my-attendance/:id/reason', attendanceCtrl.submitLateReason);

// 2. Get Raw Punch Logs
router.get('/raw-logs', requireDoorLogsView, attendanceCtrl.getRawLogs);

// 3. Remote Door Unlock
router.post('/remote-unlock', requireAttendanceAdmin, attendanceCtrl.remoteDoorUnlock);

// 4. List Connected Devices & Add Manual Device
router.get('/devices', requireAttendanceAdmin, attendanceCtrl.getDevices);
router.post('/devices', requireAttendanceAdmin, attendanceCtrl.addDevice);

// 4.1 Pending Unregistered Devices Approval Queue
router.get('/pending-devices', requireAttendanceAdmin, attendanceCtrl.getPendingDevices);
router.post('/pending-devices/:id/approve', requireAttendanceAdmin, attendanceCtrl.approvePendingDevice);
router.delete('/pending-devices/:id', requireAttendanceAdmin, attendanceCtrl.dismissPendingDevice);

// 5. Update Device Configuration (Access Only vs Attendance & Access)
router.patch('/devices/:id', requireAttendanceAdmin, attendanceCtrl.updateDeviceConfig);
router.delete('/devices/:id', requireAttendanceAdmin, attendanceCtrl.deleteDevice);

// 6. Send Device Command (Unlock, Reboot, Sync Users, Check)
router.post('/device-command', requireAttendanceAdmin, attendanceCtrl.sendDeviceCommand);

// 7. Manual Attendance Adjustment (Admin / Manager)
router.post('/adjust', requireAttendanceAdmin, attendanceCtrl.adjustAttendance);

// 8. Late Arrival Approvals (Leave Approver / Admin)
router.get('/late-approvals', attendanceCtrl.getLateApprovals);
router.post('/late-approvals/:id/approve', attendanceCtrl.approveLateArrival);

// 9. Friday / Weekend Duty Roster Management (Admin / HR)
router.get('/weekend-duty-roster', requireAttendanceView, attendanceCtrl.getWeekendDutyRoster);
router.put('/weekend-duty-roster', requireAttendanceAdmin, attendanceCtrl.saveWeekendDutyRoster);
router.post('/weekend-duty-roster/copy', requireAttendanceAdmin, attendanceCtrl.copyWeekendDutyRoster);

module.exports = router;
