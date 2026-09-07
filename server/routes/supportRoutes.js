const express = require('express');
const auth = require('../middleware/auth');
const { requirePermission, requireAnyPermission } = require('../middleware/checkPermission');
const controller = require('../controllers/supportController');

const router = express.Router();
router.use(auth);
router.get('/dashboard', requirePermission('support.ticket.view'), controller.getDashboard);
router.get('/customers/search', requireAnyPermission(['support.ticket.view','support.ticket.create']), controller.searchCustomers);
router.get('/tickets', requirePermission('support.ticket.view'), controller.listTickets);
router.post('/tickets', requirePermission('support.ticket.create'), controller.createTicket);
router.get('/tickets/:id', requirePermission('support.ticket.view'), controller.getTicket);
router.patch('/tickets/:id', requireAnyPermission(['support.ticket.update','support.ticket.assign']), controller.updateTicket);
router.delete('/tickets/:id', requirePermission('support.ticket.update'), controller.deleteTicket);
router.get('/tickets/:id/comments', requirePermission('support.ticket.view'), controller.listTicketComments);
router.post('/tickets/:id/comments', requireAnyPermission(['support.ticket.update','support.ticket.assign']), controller.addTicketComment);
router.get('/customers/:customerId/comments', requirePermission('support.ticket.view'), controller.listCustomerComments);

// Verification Call
router.post('/verification', requireAnyPermission(['support.ticket.update','support.ticket.assign']), controller.saveVerificationCall);

// SMS Portal & Templates
router.get('/sms-templates', requirePermission('support.ticket.view'), controller.getSmsTemplates);
router.get('/sms-templates/:id', requirePermission('support.ticket.view'), controller.getSmsTemplate);
router.post('/sms-templates', requirePermission('support.ticket.create'), controller.createSmsTemplate);
router.put('/sms-templates/:id', requirePermission('support.ticket.update'), controller.updateSmsTemplate);
router.patch('/sms-templates/:id', requirePermission('support.ticket.update'), controller.updateSmsTemplate);
router.delete('/sms-templates/:id', requirePermission('support.ticket.update'), controller.deleteSmsTemplate);
router.post('/send-sms', requirePermission('support.ticket.create'), controller.sendSmsPortal);

router.post('/mikrotik/sync', requirePermission('support.mikrotik.sync'), controller.syncMikrotik);
router.get('/mikrotik/sync-runs', requirePermission('support.mikrotik.sync'), controller.getSyncRuns);

module.exports = router;

