const express = require('express');
const router = express.Router();
const myLeavesController = require('../controllers/myLeavesController');
const authMiddleware = require('../middleware/auth');

// Route: GET /api/my-leaves
router.get('/', authMiddleware, myLeavesController.getMyLeaves);

// Route: GET /api/my-leaves/summary?year=YYYY
router.get('/summary', authMiddleware, myLeavesController.getMyLeavesSummary);

module.exports = router;