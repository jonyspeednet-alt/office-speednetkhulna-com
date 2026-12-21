const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const { requireAnyPermission } = require('../middleware/checkPermission');
const ctrl = require('../controllers/deviceHandoverController');

router.use(authMiddleware);
router.use(requireAnyPermission(['appointment_letters.generate', 'assets.manage']));

router.post('/', ctrl.saveForm);
router.get('/next-numbers', ctrl.getNextNumbers);
router.get('/', ctrl.getMyForms);
router.get('/:id', ctrl.getFormById);
router.put('/:id', ctrl.updateForm);
router.delete('/:id', ctrl.deleteForm);

module.exports = router;
