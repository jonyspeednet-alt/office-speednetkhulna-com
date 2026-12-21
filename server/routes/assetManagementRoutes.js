const express = require('express');
const authMiddleware = require('../middleware/auth');
const {
  getMasterData,
  createOffice,
  createDesk,
  updateDesk,
  getDeskHistory,
  createCategory,
  createVendor,
  listAssets,
  createAsset,
  updateAsset,
  deleteAsset,
  moveAsset,
  assignAssetsToDesk,
  trackByCode,
  getAssetHistory,
  listAssetComponents,
  createAssetComponent,
  updateAssetComponent,
  replaceAssetComponent,
  listAssetComponentMovements,
  getSummary,
  listWarranties,
  createWarranty,
  listIssues,
  createIssue,
  updateIssueStatus,
  listRepairs,
  createRepair,
  listReplacements,
  createReplacement,
  listMovements,
  listStockItems,
  createStockItem,
  updateStockItem,
  listStockMovements,
  createStockMovement,
  getReports
} = require('../controllers/assetManagementController');
const { requireAnyPermission, requirePermission } = require('../middleware/checkPermission');

const router = express.Router();

router.use(authMiddleware);

const VIEW_PERMS = ['assets.view', 'asset_management.manage', 'assets.manage'];
const OPS_PERMS = ['asset_management.manage', 'assets.manage'];

router.get('/summary', requireAnyPermission(VIEW_PERMS), getSummary);
router.get('/reports', requireAnyPermission(VIEW_PERMS), getReports);
router.get('/masters', requireAnyPermission(VIEW_PERMS), getMasterData);
router.get('/movements', requireAnyPermission(VIEW_PERMS), listMovements);
router.get('/warranties', requireAnyPermission(VIEW_PERMS), listWarranties);
router.post('/warranties', requireAnyPermission(OPS_PERMS), createWarranty);
router.get('/issues', requireAnyPermission(VIEW_PERMS), listIssues);
router.post('/issues', requireAnyPermission(OPS_PERMS), createIssue);
router.patch('/issues/:id', requireAnyPermission(OPS_PERMS), updateIssueStatus);
router.get('/repairs', requireAnyPermission(VIEW_PERMS), listRepairs);
router.post('/repairs', requireAnyPermission(OPS_PERMS), createRepair);
router.get('/replacements', requireAnyPermission(VIEW_PERMS), listReplacements);
router.post('/replacements', requireAnyPermission(OPS_PERMS), createReplacement);
router.get('/stock-items', requireAnyPermission(VIEW_PERMS), listStockItems);
router.post('/stock-items', requirePermission('assets.manage'), createStockItem);
router.put('/stock-items/:id', requirePermission('assets.manage'), updateStockItem);
router.get('/stock-movements', requireAnyPermission(VIEW_PERMS), listStockMovements);
router.post('/stock-movements', requireAnyPermission(OPS_PERMS), createStockMovement);

router.post('/offices', requirePermission('assets.manage'), createOffice);
router.post('/desks', requirePermission('assets.manage'), createDesk);
router.put('/desks/:id', requirePermission('assets.manage'), updateDesk);
router.post('/desks/:id/assign-assets', requireAnyPermission(OPS_PERMS), assignAssetsToDesk);
router.get('/desks/:id/history', requireAnyPermission(VIEW_PERMS), getDeskHistory);
router.post('/categories', requirePermission('assets.manage'), createCategory);
router.post('/vendors', requirePermission('assets.manage'), createVendor);
router.get('/track', requireAnyPermission(VIEW_PERMS), trackByCode);

router.get('/', requireAnyPermission(VIEW_PERMS), listAssets);
router.post('/', requirePermission('assets.manage'), createAsset);
router.put('/:id', requirePermission('assets.manage'), updateAsset);
router.delete('/:id', requirePermission('assets.manage'), deleteAsset);
router.post('/:id/move', requireAnyPermission(OPS_PERMS), moveAsset);
router.get('/:id/components', requireAnyPermission(VIEW_PERMS), listAssetComponents);
router.post('/:id/components', requireAnyPermission(OPS_PERMS), createAssetComponent);
router.get('/:id/component-movements', requireAnyPermission(VIEW_PERMS), listAssetComponentMovements);
router.put('/components/:componentId', requireAnyPermission(OPS_PERMS), updateAssetComponent);
router.post('/components/:componentId/replace', requireAnyPermission(OPS_PERMS), replaceAssetComponent);
router.get('/:id/history', requireAnyPermission(VIEW_PERMS), getAssetHistory);

module.exports = router;
