const express = require('express');
const router = express.Router();
const employeeController = require('../controllers/employeeController');
const authMiddleware = require('../middleware/auth');
const { requirePermission, requireAnyPermission } = require('../middleware/checkPermission');
const multer = require('multer');
const path = require('path');
const { createValidatedDiskStorage } = require('../middleware/uploadMiddleware');

const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');
const requireFreshAuth = (req, res, next) => {
    req.requireFreshAuth = true;
    next();
};

const EXT_BY_MIME = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
};

const storage = createValidatedDiskStorage({
    destination: UPLOADS_DIR,
    filename: (req, file, mime) => {
        // S12: never reuse the client filename (x.html / x.svg → same-origin
        // script). Random name + extension from an image allowlist only.
        const ext = EXT_BY_MIME[mime] || '';
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        // NID scans get an identifiable prefix so the static mount can
        // gate them behind auth (profile photos stay public for the directory).
        const prefix = file.fieldname === 'nid_pic' ? 'nid-' : '';
        return prefix + uniqueSuffix + ext;
    },
    // Create NID scans private: nginx must never read NID scans.
    mode: (req, file) => (file.fieldname === 'nid_pic' ? 0o600 : undefined),
});
// S12: image allowlist + magic-byte verification + 5 MB cap.
const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024, files: 2 },
    fileFilter: (req, file, cb) => {
        const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
        if (!EXT_BY_MIME[mime]) {
            return cb(new Error('Only JPG/PNG/WebP/GIF images are allowed'), false);
        }
        cb(null, true);
    },
});

const employeeUpload = upload.fields([{ name: 'profile_pic', maxCount: 1 }, { name: 'nid_pic', maxCount: 1 }]);
// Convert multer errors (size/type) into JSON 400s instead of HTML pages.
const handleEmployeeUpload = (req, res, next) => {
    employeeUpload(req, res, (err) => {
        if (err) return res.status(400).json({ message: 'Photo must be ≤5 MB (JPG/PNG/WebP/GIF)' });
        next();
    });
};

router.get('/', requireFreshAuth, authMiddleware, employeeController.getEmployees);
router.get('/presence', authMiddleware, employeeController.getEmployeePresence);
router.get('/departments', authMiddleware, employeeController.getDepartments);
router.get('/next-id', authMiddleware, requireAnyPermission(['users.manage', 'employees.create_edit']), employeeController.getNextEmployeeId);
router.post('/', authMiddleware, requireAnyPermission(['users.manage', 'employees.create_edit']), handleEmployeeUpload, employeeController.addEmployee);

// NEW: Toggle employee status (Active <-> Inactive)
router.patch('/:id/status', authMiddleware, requireAnyPermission(['users.manage', 'employees.create_edit']), employeeController.toggleEmployeeStatus);
router.post('/:id/reset-password', authMiddleware, requirePermission('users.manage'), employeeController.resetEmployeePassword);

router.get('/:id/history', authMiddleware, employeeController.getProfileHistory);
router.get('/:id/biometric-pin/reveal', requireFreshAuth, authMiddleware, employeeController.revealBiometricPin);

router.get('/:id', requireFreshAuth, authMiddleware, employeeController.getEmployeeById);
router.put('/:id', authMiddleware, requireAnyPermission(['users.manage', 'users.edit.any', 'employees.create_edit']), handleEmployeeUpload, employeeController.updateEmployee);
// Route lists users.edit.any to match the controller's canEditAnyProfile gate above.

module.exports = router;
