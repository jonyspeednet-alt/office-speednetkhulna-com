const express = require('express');
const router = express.Router();
const noticeController = require('../controllers/noticeController');
const authMiddleware = require('../middleware/auth');
const { requirePermission } = require('../middleware/checkPermission');

// Dashboard notices are authenticated and filtered by the current user's audience.
router.get('/', authMiddleware, noticeController.getActiveNotices);
router.post('/:id/acknowledge', authMiddleware, noticeController.acknowledgeNotice);

// Management APIs require the existing notices.manage / p_notices permission.
router.get('/manage/options', authMiddleware, requirePermission('notices.manage'), noticeController.getManagementOptions);
router.get('/manage', authMiddleware, requirePermission('notices.manage'), noticeController.getManagedNotices);
router.post('/', authMiddleware, requirePermission('notices.manage'), noticeController.createNotice);
router.put('/:id', authMiddleware, requirePermission('notices.manage'), noticeController.updateNotice);
router.patch('/:id/status', authMiddleware, requirePermission('notices.manage'), noticeController.updateNoticeStatus);
router.patch('/:id/pin', authMiddleware, requirePermission('notices.manage'), noticeController.toggleNoticePin);
router.delete('/:id', authMiddleware, requirePermission('notices.manage'), noticeController.deleteNotice);

module.exports = router;
