// routes/biometricRoutes.js
// ZKTeco Push Protocol routes + Admin Management endpoints

const express = require('express');
const router = express.Router();
const biometricPushCtrl = require('../controllers/biometricPushController');

// Parse text/plain or raw payload for ZKTeco terminals
const rawTextParser = express.text({ type: ['text/*', 'application/octet-stream', 'application/x-www-form-urlencoded'], limit: '5mb' });

// ==========================================
// 1. ZKTeco ADMS Terminal Endpoints (No Auth needed - Secured by SN & Network)
// ==========================================

// Handshake & Attendance Push
router.all('/iclock/cdata', rawTextParser, biometricPushCtrl.handleCData);

// Fetch pending commands from server
router.all('/iclock/getrequest', biometricPushCtrl.handleGetRequest);

// Report command execution results
router.all('/iclock/devicecmd', rawTextParser, biometricPushCtrl.handleDeviceCmd);

module.exports = router;
