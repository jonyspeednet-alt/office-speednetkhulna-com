// routes/attendanceRoutes.js
// Admin & Portal Attendance Management Routes

const express = require('express');
const router = express.Router();
const attendanceCtrl = require('../controllers/attendanceController');
const requireAuth = require('../middleware/auth');

// All attendance dashboard routes require authentication
router.use(requireAuth);

// 1. Get Daily Attendance Summary
router.get('/daily-summary', attendanceCtrl.getDailySummary);

// 1.1 Get Monthly Attendance Matrix
router.get('/monthly-matrix', attendanceCtrl.getMonthlyMatrix);

// 2. Get Raw Punch Logs
router.get('/raw-logs', attendanceCtrl.getRawLogs);

// 3. Remote Door Unlock
router.post('/remote-unlock', attendanceCtrl.remoteDoorUnlock);

// 4. List Connected Devices & Add Manual Device
router.get('/devices', attendanceCtrl.getDevices);
router.post('/devices', attendanceCtrl.addDevice);

// 5. Update Device Configuration (Access Only vs Attendance & Access)
router.patch('/devices/:id', attendanceCtrl.updateDeviceConfig);
router.delete('/devices/:id', attendanceCtrl.deleteDevice);

// 6. Send Device Command (Unlock, Reboot, Sync Users, Check)
router.post('/device-command', attendanceCtrl.sendDeviceCommand);

// 7. Manual Attendance Adjustment (Admin / Manager)
router.post('/adjust', attendanceCtrl.adjustAttendance);

module.exports = router;
