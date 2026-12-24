const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const auth = require('../middleware/auth');
const { requirePermission, requireAnyPermission } = require('../middleware/checkPermission');
const { requireOwnTicket } = require('../middleware/technicianScope');
const { requireSupportOffice, requireSupportOfficeTicket } = require('../middleware/supportOfficeScope');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

// Spam/storage-fill guards (per authenticated user; limits are generous).
const abuseLimiter = (prefix, limit, windowMs = 15 * 60 * 1000) => rateLimit({
  windowMs,
  limit,
  standardHeaders: false,
  legacyHeaders: false,
  keyGenerator: (req) =>
    req.user?.id ? `${prefix}:${req.user.id}` : `${prefix}-ip:${ipKeyGenerator(req.ip)}`,
  handler: (req, res) => res.status(429).json({ success: false, message: 'Too many requests. Please try again later.' }),
});
const commentLimiter = abuseLimiter('support-comment', 60);
const callHandoffLimiter = abuseLimiter('support-call-handoff', 30);
const attachmentLimiter = abuseLimiter('support-attach', 20);
const deviceTokenLimiter = abuseLimiter('device-token', 20);
const appVersionGate = require('../middleware/appVersionGate');
const { fail } = require('../utilities/apiResponse');
const controller = require('../controllers/supportController');
const reportController = require('../controllers/supportReportController');
const analyticsController = require('../controllers/supportAnalyticsController');
const operationsController = require('../controllers/supportOperationsController');
const verificationCallController = require('../controllers/supportVerificationController');
const routerController = require('../controllers/supportRouterController');
const liveController = require('../controllers/supportLiveStatusController');

const { createValidatedDiskStorage } = require('../middleware/uploadMiddleware');

// Work photos from the technician app.
const ATTACHMENTS_DIR = path.join(__dirname, '..', 'uploads', 'ticket_attachments');
const ATTACHMENT_EXT_BY_MIME = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const attachmentUpload = multer({
  storage: createValidatedDiskStorage({
    destination: ATTACHMENTS_DIR,
    filename: (req, file, mime) => {
      return `ticket-${Date.now()}-${Math.round(Math.random() * 1E9)}${ATTACHMENT_EXT_BY_MIME[mime] || ''}`;
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
    if (!ATTACHMENT_EXT_BY_MIME[mime]) {
      return cb(new Error('Only JPG/PNG/WebP/GIF images are allowed'), false);
    }
    cb(null, true);
  },
});
// Convert multer errors (size/type) into JSON 400s instead of HTML pages.
const handleAttachmentUpload = (req, res, next) => {
  attachmentUpload.single('photo')(req, res, (err) => {
    if (err) {
      // Collapse multer internals to fixed strings (lib fingerprinting)
      const msg = /File too large/i.test(err.message || '') ? 'File too large' : 'Photo upload failed';
      return fail(res, msg, 400);
    }
    return next();
  });
};

const router = express.Router();
router.use(auth);
// Mobile app config: auth only (no permission check). Kept BEFORE the
// version gate so outdated apps can still fetch apk_url/message.
router.get('/app-config', controller.getAppConfig);
// Mobile version gate: skips web clients (no X-App-Version header).
router.use(appVersionGate);
router.get('/dashboard', requirePermission('support.ticket.view'), requireSupportOffice, controller.getDashboard);
router.get('/reports/technician-register', requirePermission('support.ticket.view'), requireSupportOffice, reportController.getTechnicianSupportRegister);
router.get('/reports/technician-register/export', requirePermission('support.ticket.view'), requireSupportOffice, analyticsController.exportTechnicianRegister);
router.get('/reports/heatmap', requirePermission('support.ticket.view'), requireSupportOffice, analyticsController.getTechnicianHeatmap);
router.get('/reports/heatmap/export', requirePermission('support.ticket.view'), requireSupportOffice, analyticsController.exportTechnicianHeatmap);
router.get('/reports/repeat-support', requirePermission('support.ticket.view'), requireSupportOffice, analyticsController.getRepeatSupportReport);
router.get('/reports/repeat-support/export', requirePermission('support.ticket.view'), requireSupportOffice, analyticsController.exportRepeatSupportReport);

// Operations, Team Deployment & Daily Closing Dashboard
router.get('/operations/closing-dashboard', requirePermission('support.ticket.view'), requireSupportOffice, operationsController.getClosingDashboard);
router.get('/operations/closing-dashboard/export', requirePermission('support.ticket.view'), requireSupportOffice, operationsController.exportClosingDashboard);
router.get('/operations/teams', requirePermission('support.ticket.view'), requireSupportOffice, operationsController.listTeams);
router.post('/operations/teams', requirePermission('support.ticket.assign'), requireSupportOffice, operationsController.createTeam);
router.patch('/operations/teams/:id', requirePermission('support.ticket.assign'), requireSupportOffice, operationsController.updateTeam);
router.delete('/operations/teams/:id', requirePermission('support.ticket.assign'), requireSupportOffice, operationsController.deleteTeam);
router.put('/operations/rosters', requirePermission('support.ticket.assign'), requireSupportOffice, operationsController.saveDailyRoster);
router.post('/operations/rosters/copy-previous', requirePermission('support.ticket.assign'), requireSupportOffice, operationsController.copyPreviousRoster);
router.put('/operations/closing-log', requirePermission('support.ticket.assign'), requireSupportOffice, operationsController.saveClosingLog);

router.get('/customers/search', requireAnyPermission(['support.ticket.view','support.ticket.create']), controller.searchCustomers);
router.get('/tickets', requirePermission('support.ticket.view'), requireSupportOffice, controller.listTickets);
router.get('/tickets/export', requirePermission('support.ticket.view'), requireSupportOffice, analyticsController.exportTicketsExcel);
router.get('/tickets/my-summary', requirePermission('support.ticket.view'), requireSupportOffice, controller.getMySummary);
router.post('/tickets', requirePermission('support.ticket.create'), requireSupportOffice, controller.createTicket);
router.get('/tickets/:id', requirePermission('support.ticket.view'), requireSupportOffice, requireOwnTicket, requireSupportOfficeTicket, controller.getTicket);
router.post('/tickets/:id/call-handoffs', requireAnyPermission(['support.ticket.update', 'support.ticket.assign']), requireSupportOffice, requireOwnTicket, requireSupportOfficeTicket, callHandoffLimiter, controller.log3cxCallHandoff);
router.get('/tickets/:id/live-status', requirePermission('support.ticket.view'), requireSupportOffice, requireOwnTicket, requireSupportOfficeTicket, liveController.getTicketLiveStatus);
router.patch('/tickets/:id', requireAnyPermission(['support.ticket.update','support.ticket.assign']), requireSupportOffice, requireOwnTicket, requireSupportOfficeTicket, controller.updateTicket);
router.delete('/tickets/:id', requireAnyPermission(['support.ticket.update','support.ticket.assign']), requireSupportOffice, requireOwnTicket, requireSupportOfficeTicket, controller.deleteTicket);
// Admin or support.ticket.revert holder can undo an accidental solve/close.
router.post('/tickets/:id/revert', requireAnyPermission(['support.ticket.revert','support.ticket.update','support.ticket.assign']), requireSupportOffice, requireOwnTicket, requireSupportOfficeTicket, controller.revertSolvedTicket);
router.get('/tickets/:id/comments', requirePermission('support.ticket.view'), requireSupportOffice, requireOwnTicket, requireSupportOfficeTicket, controller.listTicketComments);
router.post('/tickets/:id/comments', requireAnyPermission(['support.ticket.update','support.ticket.assign']), requireSupportOffice, requireOwnTicket, requireSupportOfficeTicket, commentLimiter, controller.addTicketComment);
router.get('/customers/:customerId/comments', requirePermission('support.ticket.view'), requireSupportOffice, controller.listCustomerComments);
router.post('/tickets/:id/attachments', requireAnyPermission(['support.ticket.update','support.ticket.assign']), requireSupportOffice, requireOwnTicket, requireSupportOfficeTicket, attachmentLimiter, handleAttachmentUpload, controller.addTicketAttachment);
router.get('/tickets/:id/attachments/:file', requirePermission('support.ticket.view'), requireSupportOffice, requireOwnTicket, requireSupportOfficeTicket, controller.getTicketAttachment);

// Technician work reports (Standard fields). Submit: update perm + own
// ticket (requireOwnTicket). Review: assign perm holders (any reviewer).
router.post('/tickets/:id/reports', requireAnyPermission(['support.ticket.update','support.ticket.assign']), requireSupportOffice, requireOwnTicket, requireSupportOfficeTicket, attachmentLimiter, handleAttachmentUpload, controller.submitWorkReport);
router.patch('/tickets/:id/reports/:reportId', requirePermission('support.ticket.assign'), requireSupportOffice, requireSupportOfficeTicket, controller.reviewWorkReport);

// Mobile push registration (authenticated; mobile sends Bearer — authMiddleware
// accepts it. Auth closes the unauthenticated token-table spam hole.)
router.post('/device-token', auth, deviceTokenLimiter, controller.registerDeviceToken);
router.delete('/device-token', auth, deviceTokenLimiter, controller.unregisterDeviceToken);

// Verification Call
router.post('/verification', requireAnyPermission(['support.ticket.update','support.ticket.assign']), requireSupportOffice, requireSupportOfficeTicket, controller.saveVerificationCall);
router.get('/verification-calls/queue', requirePermission('support.ticket.view'), requireSupportOffice, verificationCallController.listVerificationCallQueue);
router.get('/verification-calls/report', requirePermission('support.ticket.view'), requireSupportOffice, verificationCallController.listVerificationCallReport);
router.get('/verification-calls/analytics', requirePermission('support.ticket.view'), requireSupportOffice, verificationCallController.listVerificationCallAnalytics);
router.get('/verification-calls/analytics/export', requirePermission('support.ticket.view'), requireSupportOffice, verificationCallController.exportVerificationCallMonth);
router.get('/verification-calls/analytics/export-xlsx', requirePermission('support.ticket.view'), requireSupportOffice, analyticsController.exportVerificationAnalyticsExcel);
router.post(
  '/verification-calls/tickets/:id/attempts',
  requireAnyPermission(['support.ticket.update', 'support.ticket.assign']),
  requireSupportOffice,
  requireOwnTicket,
  requireSupportOfficeTicket,
  verificationCallController.startVerificationCallAttempt
);
router.patch(
  '/verification-calls/tickets/:id/attempts/:attemptId',
  requireAnyPermission(['support.ticket.update', 'support.ticket.assign']),
  requireSupportOffice,
  requireOwnTicket,
  requireSupportOfficeTicket,
  verificationCallController.finishVerificationCallAttempt
);

// SMS Portal & Templates
router.get('/sms-templates', requirePermission('support.ticket.view'), controller.getSmsTemplates);
router.get('/sms-templates/:id', requirePermission('support.ticket.view'), controller.getSmsTemplate);
router.post('/sms-templates', requirePermission('support.ticket.create'), controller.createSmsTemplate);
router.put('/sms-templates/:id', requirePermission('support.ticket.update'), controller.updateSmsTemplate);
router.patch('/sms-templates/:id', requirePermission('support.ticket.update'), controller.updateSmsTemplate);
router.delete('/sms-templates/:id', requirePermission('support.ticket.update'), controller.deleteSmsTemplate);
router.post('/send-sms', requirePermission('support.ticket.create'), controller.sendSmsPortal);
router.get('/sms-balance', requireAnyPermission(['support.ticket.view', 'support.ticket.create']), controller.getSmsBalance);
router.get('/sms-logs', requirePermission('support.ticket.view'), controller.listSmsLogs);
router.get('/whatsapp/sessions', requireAnyPermission(['support.ticket.view', 'leave.manage']), controller.getWhatsAppSessions);
router.post('/whatsapp/reconnect', requireAnyPermission(['support.ticket.create', 'support.ticket.update', 'leave.manage']), controller.reconnectWhatsAppSession);
router.post('/whatsapp/disconnect', requireAnyPermission(['support.ticket.create', 'support.ticket.update', 'leave.manage']), controller.disconnectWhatsAppSession);

router.post('/mikrotik/sync', requirePermission('support.mikrotik.sync'), controller.syncMikrotik);
router.get('/mikrotik/sync-runs', requirePermission('support.mikrotik.sync'), controller.getSyncRuns);

// MikroTik router inventory (password_enc never leaves the API).
// `/mikrotik/routers/...` and `/mikrotik/sync-runs` are distinct paths, so no
// clash; `:id` item routes and `:id/test|:id/sync` differ by full path+method.
router.get('/mikrotik/routers', requirePermission('support.mikrotik.sync'), routerController.listRouters);
router.post('/mikrotik/routers', requirePermission('support.router.manage'), routerController.createRouter);
router.get('/mikrotik/routers/:id', requirePermission('support.mikrotik.sync'), routerController.getRouter);
router.put('/mikrotik/routers/:id', requirePermission('support.router.manage'), routerController.updateRouter);
router.patch('/mikrotik/routers/:id', requirePermission('support.router.manage'), routerController.updateRouter);
router.delete('/mikrotik/routers/:id', requirePermission('support.router.manage'), routerController.deleteRouter);
router.post('/mikrotik/routers/:id/test', requirePermission('support.router.manage'), routerController.testRouterConnection);
router.post('/mikrotik/routers/:id/sync', requirePermission('support.mikrotik.sync'), routerController.syncOneRouter);

module.exports = router;
