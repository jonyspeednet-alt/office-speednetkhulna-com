import { useMemo, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getAssetSummary,
  getAssetMasters,
  getAssets,
  saveAsset,
  updateAsset,
  deleteAsset,
  getAssetWarranties,
  getAssetIssues,
  getAssetRepairs,
  getAssetReplacements,
  getAssetMovements,
  getAssetStockItems,
  getAssetStockMovements,
  saveAssetStockItem,
  updateAssetStockItem,
  saveAssetStockMovement,
  saveAssetDesk,
  updateAssetDesk,
  getAssetDeskHistory,
} from '../services/assetService';
import { getItProducts } from '../services/itProductService';

const ASSET_STALE_TIME = 60_000;

export const ASSET_QUERY_KEYS = {
  summary: ['assets', 'summary'],
  masters: ['assets', 'masters'],
  list: ['assets', 'list'],
  itProducts: ['assets', 'it-products'],
  stockItems: ['assets', 'stock-items'],
  stockMovements: ['assets', 'stock-movements'],
  warranties: ['assets', 'warranties'],
  issues: ['assets', 'issues'],
  repairs: ['assets', 'repairs'],
  replacements: ['assets', 'replacements'],
  movements: ['assets', 'movements'],
};

const EMPTY_ARRAY = [];
const EMPTY_MASTERS = {
  categories: EMPTY_ARRAY,
  offices: EMPTY_ARRAY,
  desks: EMPTY_ARRAY,
  vendors: EMPTY_ARRAY,
  users: EMPTY_ARRAY,
};

export const isAssetBooked = (asset) => {
  if (!asset) return false;
  const st = String(asset.status || '').toLowerCase();
  if (['retired', 'broken', 'disposed', 'lost', 'replaced'].includes(st)) return false;
  return Boolean(
    asset.desk_id ||
    asset.assigned_user_id ||
    ['active', 'in_use', 'assigned'].includes(st)
  );
};

export const isAssetInStock = (asset) => {
  if (!asset) return false;
  const st = String(asset.status || '').toLowerCase();
  return !asset.desk_id && !asset.assigned_user_id && st === 'in_stock';
};

export const useAssetOverview = () => {
  const queryClient = useQueryClient();

  const summaryQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.summary,
    queryFn: getAssetSummary,
    staleTime: ASSET_STALE_TIME,
  });

  const mastersQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.masters,
    queryFn: getAssetMasters,
    staleTime: ASSET_STALE_TIME,
  });

  const refetch = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.summary }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.masters }),
      ]),
    [queryClient]
  );

  const error =
    summaryQuery.isError || mastersQuery.isError
      ? 'Some dashboard data could not be loaded'
      : null;

  return {
    summary: summaryQuery.data ?? null,
    reports: {},
    masters: mastersQuery.data ?? EMPTY_MASTERS,
    loading: summaryQuery.isLoading || mastersQuery.isLoading,
    error,
    refetch,
  };
};

export const useItProductsCatalog = () => {
  const query = useQuery({
    queryKey: ASSET_QUERY_KEYS.itProducts,
    queryFn: () => getItProducts(),
    staleTime: ASSET_STALE_TIME,
  });

  return {
    items: Array.isArray(query.data?.items) ? query.data.items : EMPTY_ARRAY,
    summary: query.data?.summary || {},
    data: query.data || { items: EMPTY_ARRAY, summary: {} },
    loading: query.isLoading,
    fetching: query.isFetching,
    error: query.isError ? 'Failed to load IT products' : null,
    refetch: query.refetch,
  };
};

export const useAssetWarranties = () => {
  const query = useQuery({
    queryKey: ASSET_QUERY_KEYS.warranties,
    queryFn: getAssetWarranties,
    staleTime: ASSET_STALE_TIME,
  });

  return {
    items: Array.isArray(query.data) ? query.data : EMPTY_ARRAY,
    loading: query.isLoading,
    fetching: query.isFetching,
    error: query.isError ? 'Failed to load warranties' : null,
    refetch: query.refetch,
  };
};

export const useAssetIssues = () => {
  const query = useQuery({
    queryKey: ASSET_QUERY_KEYS.issues,
    queryFn: getAssetIssues,
    staleTime: ASSET_STALE_TIME,
  });

  return {
    items: Array.isArray(query.data) ? query.data : EMPTY_ARRAY,
    loading: query.isLoading,
    fetching: query.isFetching,
    error: query.isError ? 'Failed to load issues' : null,
    refetch: query.refetch,
  };
};

export const useAssets = (search = '', filters = {}) => {
  const queryClient = useQueryClient();

  const itemsQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.list,
    queryFn: () => getAssets({ limit: 500 }),
    staleTime: ASSET_STALE_TIME,
  });

  const mastersQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.masters,
    queryFn: getAssetMasters,
    staleTime: ASSET_STALE_TIME,
  });

  const allItems = Array.isArray(itemsQuery.data) ? itemsQuery.data : EMPTY_ARRAY;
  const masters = mastersQuery.data ?? EMPTY_MASTERS;
  const categories = masters.categories || EMPTY_ARRAY;
  const offices = masters.offices || EMPTY_ARRAY;
  const desks = masters.desks || EMPTY_ARRAY;
  const vendors = masters.vendors || EMPTY_ARRAY;
  const users = masters.users || EMPTY_ARRAY;

  const statusFilter = filters?.status || 'all';
  const officeFilter = filters?.office_id || 'all';
  const categoryFilter = filters?.category_id || 'all';
  const availabilityFilter = filters?.availability || 'all';

  const items = useMemo(() => {
    const q = String(search || '').trim().toLowerCase();
    return allItems.filter((a) => {
      if (statusFilter !== 'all' && String(a.status || '') !== String(statusFilter)) return false;
      if (officeFilter !== 'all' && String(a.office_id || '') !== String(officeFilter)) return false;
      if (categoryFilter !== 'all' && String(a.category_id || '') !== String(categoryFilter)) return false;
      if (availabilityFilter === 'in_stock' && !isAssetInStock(a)) return false;
      if (availabilityFilter === 'booked' && !isAssetBooked(a)) return false;
      if (q) {
        const hay = [
          a.asset_tag,
          a.tracking_code,
          a.asset_name,
          a.brand,
          a.model,
          a.serial_number,
          a.imei_number,
          a.category_name,
          a.vendor_name,
          a.office_name,
          a.desk_no ? `desk ${a.desk_no}` : '',
          a.desk_code,
          a.desk_label,
          a.assigned_user_name,
          a.desk_occupant_name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allItems, search, statusFilter, officeFilter, categoryFilter, availabilityFilter]);

  const invalidateAssetQueries = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.list }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.masters }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.summary }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.warranties }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.movements }),
      ]),
    [queryClient]
  );

  const create = useCallback(
    async (payload) => {
      await saveAsset(payload);
      await invalidateAssetQueries();
    },
    [invalidateAssetQueries]
  );

  const update = useCallback(
    async (id, payload) => {
      await updateAsset(id, payload);
      await invalidateAssetQueries();
    },
    [invalidateAssetQueries]
  );

  const remove = useCallback(
    async (id, reason) => {
      await deleteAsset(id, reason);
      await invalidateAssetQueries();
    },
    [invalidateAssetQueries]
  );

  return {
    items,
    allItems,
    categories,
    offices,
    desks,
    vendors,
    users,
    loading: itemsQuery.isLoading || mastersQuery.isLoading,
    error: itemsQuery.isError || mastersQuery.isError ? 'Failed to load assets' : null,
    refetch: invalidateAssetQueries,
    create,
    update,
    remove,
  };
};

export const useDesks = () => {
  const queryClient = useQueryClient();

  const mastersQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.masters,
    queryFn: getAssetMasters,
    staleTime: ASSET_STALE_TIME,
  });

  const masters = mastersQuery.data ?? EMPTY_MASTERS;

  const refetch = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.masters }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.summary }),
      ]),
    [queryClient]
  );

  const update = useCallback(
    async (id, payload) => {
      await updateAssetDesk(id, payload);
      await refetch();
    },
    [refetch]
  );

  const create = useCallback(
    async (payload) => {
      await saveAssetDesk(payload);
      await refetch();
    },
    [refetch]
  );

  const getHistory = useCallback(async (id) => getAssetDeskHistory(id), []);

  return {
    items: masters.desks || EMPTY_ARRAY,
    offices: masters.offices || EMPTY_ARRAY,
    users: masters.users || EMPTY_ARRAY,
    loading: mastersQuery.isLoading,
    error: mastersQuery.isError ? 'Failed to load desks' : null,
    refetch,
    create,
    update,
    getHistory,
  };
};

export const useStock = () => {
  const queryClient = useQueryClient();

  const itemsQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.stockItems,
    queryFn: getAssetStockItems,
    staleTime: ASSET_STALE_TIME,
  });

  const movementsQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.stockMovements,
    queryFn: getAssetStockMovements,
    staleTime: ASSET_STALE_TIME,
  });

  const mastersQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.masters,
    queryFn: getAssetMasters,
    staleTime: ASSET_STALE_TIME,
  });

  const masters = mastersQuery.data ?? EMPTY_MASTERS;

  const refetch = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.stockItems }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.stockMovements }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.masters }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.summary }),
      ]),
    [queryClient]
  );

  const createItem = useCallback(
    async (payload) => {
      await saveAssetStockItem(payload);
      await refetch();
    },
    [refetch]
  );

  const updateItem = useCallback(
    async (id, payload) => {
      await updateAssetStockItem(id, payload);
      await refetch();
    },
    [refetch]
  );

  const createMovement = useCallback(
    async (payload) => {
      await saveAssetStockMovement(payload);
      await refetch();
    },
    [refetch]
  );

  return {
    items: Array.isArray(itemsQuery.data) ? itemsQuery.data : EMPTY_ARRAY,
    movements: Array.isArray(movementsQuery.data) ? movementsQuery.data : EMPTY_ARRAY,
    categories: masters.categories || EMPTY_ARRAY,
    offices: masters.offices || EMPTY_ARRAY,
    desks: masters.desks || EMPTY_ARRAY,
    vendors: masters.vendors || EMPTY_ARRAY,
    loading: itemsQuery.isLoading || movementsQuery.isLoading || mastersQuery.isLoading,
    error: itemsQuery.isError || movementsQuery.isError || mastersQuery.isError ? 'Failed to load stock' : null,
    refetch,
    createItem,
    updateItem,
    createMovement,
  };
};

export const useHistory = () => {
  const queryClient = useQueryClient();

  const movementsQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.movements,
    queryFn: getAssetMovements,
    staleTime: ASSET_STALE_TIME,
  });

  const warrantiesQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.warranties,
    queryFn: getAssetWarranties,
    staleTime: ASSET_STALE_TIME,
  });

  const issuesQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.issues,
    queryFn: getAssetIssues,
    staleTime: ASSET_STALE_TIME,
  });

  const repairsQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.repairs,
    queryFn: getAssetRepairs,
    staleTime: ASSET_STALE_TIME,
  });

  const replacementsQuery = useQuery({
    queryKey: ASSET_QUERY_KEYS.replacements,
    queryFn: getAssetReplacements,
    staleTime: ASSET_STALE_TIME,
  });

  const issues = Array.isArray(issuesQuery.data) ? issuesQuery.data : EMPTY_ARRAY;

  const items = useMemo(() => {
    const allItems = [];

    if (Array.isArray(movementsQuery.data)) {
      allItems.push(
        ...movementsQuery.data.map((m) => {
          const toLoc =
            [m.to_office_name, m.to_desk_no ? `Desk ${m.to_desk_no}` : null].filter(Boolean).join(' · ') ||
            'Store / Unassigned';
          const fromLoc =
            [m.from_office_name, m.from_desk_no ? `Desk ${m.from_desk_no}` : null].filter(Boolean).join(' · ') ||
            'Store';
          const givenTo = m.to_employee_name ? `${m.to_employee_name} (${toLoc})` : toLoc;
          return {
            id: `move-${m.id}`,
            type: 'movement',
            date: m.moved_at,
            title: m.reason || (m.to_desk_no || m.to_employee_name ? 'Assigned / Moved' : 'Returned to Store'),
            details: `${fromLoc} → ${givenTo}`,
            asset: `${m.tracking_code || m.asset_tag || ''} · ${m.asset_name || ''}`.trim(),
            asset_tag: m.asset_tag || '',
            tracking_code: m.tracking_code || '',
            asset_name: m.asset_name || '',
            brand: m.brand || '',
            model: m.model || '',
            serial_number: m.serial_number || '',
            imei_number: m.imei_number || '',
            category_name: m.category_name || '',
            from_employee_name: m.from_employee_name || '',
            from_location: fromLoc,
            from_desk_code: m.from_desk_code || '',
            to_employee_name: m.to_employee_name || '',
            to_employee_designation: m.to_employee_designation || '',
            to_location: toLoc,
            to_desk_no: m.to_desk_no || '',
            to_desk_code: m.to_desk_code || '',
            moved_by_name: m.moved_by_name || '',
            reason: m.reason || '',
          };
        })
      );
    }

    if (Array.isArray(warrantiesQuery.data)) {
      allItems.push(
        ...warrantiesQuery.data.map((w) => ({
          id: `warr-${w.id}`,
          type: 'warranty',
          date: w.warranty_end_date,
          title: `Warranty ${w.status}`,
          details: w.warranty_type || 'Warranty',
          asset: `${w.asset_tag || ''}${w.asset_name ? ` · ${w.asset_name}` : ''}`.trim(),
          asset_tag: w.asset_tag || '',
          asset_name: w.asset_name || '',
          to_employee_name: '',
          to_location: '',
        }))
      );
    }

    if (issues.length) {
      allItems.push(
        ...issues
          .filter((i) => i.status !== 'resolved')
          .map((i) => ({
            id: `issue-${i.id}`,
            type: 'issue',
            date: i.reported_at,
            title: i.issue_title,
            details: `Severity: ${i.severity}, Status: ${i.status}`,
            asset: `${i.asset_tag || ''}${i.asset_name ? ` · ${i.asset_name}` : ''}`.trim(),
            asset_tag: i.asset_tag || '',
            asset_name: i.asset_name || '',
            to_employee_name: '',
            to_location: '',
          }))
      );
    }

    if (Array.isArray(repairsQuery.data)) {
      allItems.push(
        ...repairsQuery.data.map((r) => ({
          id: `repair-${r.id}`,
          type: 'repair',
          date: r.completed_at || r.started_at,
          title: 'Repair completed',
          details: r.repair_action || 'Repair',
          asset: `${r.asset_tag || ''}${r.asset_name ? ` · ${r.asset_name}` : ''}`.trim(),
          asset_tag: r.asset_tag || '',
          asset_name: r.asset_name || '',
          to_employee_name: '',
          to_location: '',
        }))
      );
    }

    if (Array.isArray(replacementsQuery.data)) {
      allItems.push(
        ...replacementsQuery.data.map((r) => ({
          id: `repl-${r.id}`,
          type: 'replacement',
          date: r.replaced_at,
          title: 'Asset replaced',
          details: r.replacement_reason || 'Replacement',
          asset: r.old_asset_tag || '',
          asset_tag: r.old_asset_tag || '',
          asset_name: '',
          to_employee_name: '',
          to_location: '',
        }))
      );
    }

    allItems.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
    return allItems;
  }, [movementsQuery.data, warrantiesQuery.data, issues, repairsQuery.data, replacementsQuery.data]);

  const refetch = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.movements }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.warranties }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.issues }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.repairs }),
        queryClient.invalidateQueries({ queryKey: ASSET_QUERY_KEYS.replacements }),
      ]),
    [queryClient]
  );

  const loading =
    movementsQuery.isLoading ||
    warrantiesQuery.isLoading ||
    issuesQuery.isLoading ||
    repairsQuery.isLoading ||
    replacementsQuery.isLoading;

  const error =
    movementsQuery.isError ||
    warrantiesQuery.isError ||
    issuesQuery.isError ||
    repairsQuery.isError ||
    replacementsQuery.isError
      ? 'Failed to load history'
      : null;

  return { items, issues, loading, error, refetch };
};
