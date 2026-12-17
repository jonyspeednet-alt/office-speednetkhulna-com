const express = require('express');
const router = express.Router();
const menuController = require('../controllers/menuController');
const authMiddleware = require('../middleware/auth');
const { requirePermission } = require('../middleware/checkPermission');

router.get('/', authMiddleware, requirePermission('menus.manage'), menuController.getMenus);
router.get('/catalog', authMiddleware, requirePermission('menus.manage'), menuController.getMenuCatalog);
router.post('/', authMiddleware, requirePermission('menus.manage'), menuController.saveMenu);
router.post('/order', authMiddleware, requirePermission('menus.manage'), menuController.updateMenuOrder);
router.patch('/visibility', authMiddleware, requirePermission('menus.manage'), menuController.updateMenuVisibilityBulk);
router.delete('/:id', authMiddleware, requirePermission('menus.manage'), menuController.deleteMenu);

module.exports = router;
