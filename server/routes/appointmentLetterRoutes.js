const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const { requireRole } = require('../middleware/checkPermission');
const ctrl = require('../controllers/appointmentLetterController');

router.use(authMiddleware);
router.use(requireRole('super admin'));

router.post('/', ctrl.saveLetter);
router.get('/', ctrl.getMyLetters);
router.get('/:id', ctrl.getLetterById);
router.put('/:id', ctrl.updateLetter);
router.delete('/:id', ctrl.deleteLetter);

module.exports = router;
