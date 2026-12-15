const express = require('express');
const authMiddleware = require('../middleware/auth');
const {
  listPurchaseOrders,
  listProcurementVendors,
  getPurchaseOrderDetails,
  createPurchaseOrder,
  updatePurchaseOrder,
  deletePurchaseOrder,
  updatePOStatus
} = require('../controllers/procurementController');
const { requireAnyPermission } = require('../middleware/checkPermission');

const router = express.Router();

router.use(authMiddleware);

const requireViewAccess = requireAnyPermission([
  'procurement.manage',
  'p_manage_procurement',
  'procurement.view',
  'p_view_procurement'
]);
const requireManageAccess = requireAnyPermission(['procurement.manage', 'p_manage_procurement']);

router.get('/vendors', requireViewAccess, listProcurementVendors);
router.get('/', requireViewAccess, listPurchaseOrders);
router.post('/', requireManageAccess, createPurchaseOrder);
router.get('/:id', requireViewAccess, getPurchaseOrderDetails);
router.put('/:id', requireManageAccess, updatePurchaseOrder);
router.delete('/:id', requireManageAccess, deletePurchaseOrder);
router.patch('/:id/status', requireManageAccess, updatePOStatus);

module.exports = router;
