const express = require('express');
const router = express.Router();
const myLeavesController = require('../controllers/myLeavesController');
const authMiddleware = require('../middleware/auth');

// Route: GET /api/my-leaves
router.get('/', authMiddleware, myLeavesController.getMyLeaves);

// Route: GET /api/my-leaves/summary?year=YYYY
router.get('/summary', authMiddleware, myLeavesController.getMyLeavesSummary);

// Route: PUT /api/my-leaves/:id (edit own Pending leave request)
router.put('/:id', authMiddleware, myLeavesController.updateMyLeave);

// Route: DELETE /api/my-leaves/:id (cancel own Pending leave request)
router.delete('/:id', authMiddleware, myLeavesController.cancelMyLeave);

module.exports = router;