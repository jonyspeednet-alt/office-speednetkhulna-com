const express = require('express');
const authMiddleware = require('../middleware/auth');
const { requireAnyPermission, requirePermission } = require('../middleware/checkPermission');
const {
  listItProducts,
  getItProductById,
  createItProduct,
  updateItProduct,
  deleteItProduct,
  listItCategories,
  createItCategory,
  deleteItCategory,
  updateItCategoryTag,
  listItBrands,
  createItBrand,
  deleteItBrand,
  listItVendors,
  getVendorPurchaseList,
  createItVendor,
  updateItVendor,
  deleteItVendor,
} = require('../controllers/itProductController');

const router = express.Router();

router.use(authMiddleware);

const VIEW_PERMS = ['assets.view', 'asset_management.manage', 'assets.manage'];

router.get('/', requireAnyPermission(VIEW_PERMS), listItProducts);

router.get('/categories', requireAnyPermission(VIEW_PERMS), listItCategories);
router.post('/categories', requirePermission('assets.manage'), createItCategory);
router.put('/categories/:id', requirePermission('assets.manage'), updateItCategoryTag);
router.delete('/categories/:id', requirePermission('assets.manage'), deleteItCategory);

router.get('/brands', requireAnyPermission(VIEW_PERMS), listItBrands);
router.post('/brands', requirePermission('assets.manage'), createItBrand);
router.delete('/brands/:id', requirePermission('assets.manage'), deleteItBrand);

router.get('/vendors/purchases', requireAnyPermission(VIEW_PERMS), getVendorPurchaseList);
router.get('/vendors', requireAnyPermission(VIEW_PERMS), listItVendors);
router.post('/vendors', requirePermission('assets.manage'), createItVendor);
router.put('/vendors/:id', requirePermission('assets.manage'), updateItVendor);
router.delete('/vendors/:id', requirePermission('assets.manage'), deleteItVendor);

router.get('/:id', requireAnyPermission(VIEW_PERMS), getItProductById);
router.post('/', requirePermission('assets.manage'), createItProduct);
router.put('/:id', requirePermission('assets.manage'), updateItProduct);
router.delete('/:id', requirePermission('assets.manage'), deleteItProduct);

module.exports = router;
