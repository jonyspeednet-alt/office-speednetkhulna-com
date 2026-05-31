const express = require('express');
const router = express.Router();
const employeeController = require('../controllers/employeeController');
const authMiddleware = require('../middleware/auth');
const { requirePermission } = require('../middleware/checkPermission');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        try {
            if (!fs.existsSync(UPLOADS_DIR)) {
                fs.mkdirSync(UPLOADS_DIR, { recursive: true });
            }
            cb(null, UPLOADS_DIR);
        } catch (err) {
            console.error('Multer destination error:', err);
            cb(err);
        }
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + '-' + file.originalname);
    }
});
const upload = multer({ storage });

router.get('/', authMiddleware, employeeController.getEmployees);
router.get('/departments', authMiddleware, employeeController.getDepartments);
router.get('/next-id', authMiddleware, requirePermission('users.manage'), employeeController.getNextEmployeeId);
router.post('/', authMiddleware, requirePermission('users.manage'), upload.fields([{ name: 'profile_pic', maxCount: 1 }, { name: 'nid_pic', maxCount: 1 }]), employeeController.addEmployee);

// NEW: Toggle employee status (Active <-> Inactive)
router.patch('/:id/status', authMiddleware, requirePermission('users.manage'), employeeController.toggleEmployeeStatus);

router.get('/:id', authMiddleware, employeeController.getEmployeeById);
router.put('/:id', authMiddleware, upload.fields([{ name: 'profile_pic', maxCount: 1 }, { name: 'nid_pic', maxCount: 1 }]), employeeController.updateEmployee);

module.exports = router;
