const express = require('express');
const controller = require('../controllers/resellerController');

const router = express.Router();

// Auto-finalize routes triggered by background cron scripts
router.post('/auto-finalize', controller.internalAutoFinalize);
router.get('/auto-finalize/status', controller.internalAutoFinalizeStatus);

module.exports = router;
