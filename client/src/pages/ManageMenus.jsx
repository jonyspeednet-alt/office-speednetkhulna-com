import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import Sortable from 'sortablejs';
import { Modal, Button } from 'react-bootstrap';
import { useQueryClient } from '@tanstack/react-query';
import {
  getMenus,
  getMenuCatalog,
  saveMenu,
  deleteMenu,
  updateMenuOrder,
} from '../services/menuService';
import { confirmAction } from '../utils/confirm';
import { t } from '../i18n';
import '../styles/ManageMenus.css';

const FALLBACK_CATEGORIES = [
  'Leave Management',
  'HR Documents',
  'Employees',
  'Work & Assets',
  'Internet',
  'Procurement',
  'System',
];

const FALLBACK_ICONS = [
  'fa-house', 'fa-gauge-high', 'fa-users', 'fa-user-shield', 'fa-calendar-days',
  'fa-calendar-check', 'fa-paper-plane', 'fa-layer-group', 'fa-chart-line',
  'fa-file-invoice-dollar', 'fa-folder-open', 'fa-clipboard-list', 'fa-boxes-stacked',
  'fa-microchip', 'fa-building', 'fa-cart-shopping', 'fa-wifi', 'fa-network-wired',
  'fa-headset', 'fa-headphones', 'fa-address-book', 'fa-route', 'fa-bullhorn',
  'fa-bars', 'fa-sitemap', 'fa-gear', 'fa-circle',
];

const isMenuVisible = (m) => m?.is_visible === 1 || m?.is_visible === true || m?.is_visible === '1';

const EMPTY_FORM = {
  id: '',
  menu_name: '',
  link: '',
  icon: '',
  permission_column: '',
  category: '',
  sort_order: 0,
  parent_id: '',
  is_visible: true,
};

const ManageMenus = () => {
  const queryClient = useQueryClient();

  const [menus, setMenus] = useState([]);
  const [catalog, setCatalog] = useState({ permissions: [], categories: FALLBACK_CATEGORIES, icons: FALLBACK_ICONS });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [treeRevision, setTreeRevision] = useState(0);

  const listRef = useRef(null);
  const sortableInstances = useRef([]);

  const [showModal, setShowModal] = useState(false);
  const [isEdit, setIsEdit] = useState(false);
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [permError, setPermError] = useState('');

  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [visibilityFilter, setVisibilityFilter] = useState('ALL');
  const [collapsedNodes, setCollapsedNodes] = useState({});

  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [message]);

  const invalidateSidebar = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['sidebarMenus'] });
  }, [queryClient]);

  const fetchAll = useCallback(async () => {
    try {
      setLoading(true);
      const [menuRows, catalogData] = await Promise.all([
        getMenus(),
        getMenuCatalog().catch(() => null),
      ]);
      setMenus(Array.isArray(menuRows) ? menuRows : []);
      if (catalogData) {
        setCatalog({
          permissions: Array.isArray(catalogData.permissions) ? catalogData.permissions : [],
          categories: Array.isArray(catalogData.categories) && catalogData.categories.length > 0
            ? catalogData.categories
            : FALLBACK_CATEGORIES,
          icons: Array.isArray(catalogData.icons) && catalogData.icons.length > 0
            ? catalogData.icons
            : FALLBACK_ICONS,
        });
      }
      setTreeRevision((r) => r + 1);
    } catch (error) {
      console.error('Error fetching menus', error);
      setMessage({ type: 'danger', text: t('manageMenus.loadFailed') });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const isFiltered = Boolean(searchTerm.trim()) || categoryFilter !== 'ALL' || visibilityFilter !== 'ALL';

  const handleSortEnd = useCallback(async () => {
    if (!listRef.current || isFiltered) return;

    const GROUP_STRIDE = 1000;
    const groupIndexByParent = new Map([['root', 0]]);
    const items = [];

    listRef.current.querySelectorAll('.menu-item').forEach((el) => {
      const id = el.getAttribute('data-id');
      const parentEl = el.parentElement ? el.parentElement.closest('.menu-item') : null;
      const parentId = parentEl ? parentEl.getAttribute('data-id') : null;
      const parentKey = parentId || 'root';
      if (!groupIndexByParent.has(parentKey)) {
        groupIndexByParent.set(parentKey, groupIndexByParent.size);
      }
      const index = el.parentElement ? Array.from(el.parentElement.children).indexOf(el) + 1 : 1;
      if (id) {
        items.push({
          id: parseInt(id, 10),
          parent_id: parentId ? parseInt(parentId, 10) : null,
          sort_order: groupIndexByParent.get(parentKey) * GROUP_STRIDE + index,
        });
      }
    });

    if (items.length === 0) return;

    try {
      await updateMenuOrder(items);
      setMessage({ type: 'success', text: t('manageMenus.orderSaved') });
      invalidateSidebar();
      await fetchAll();
    } catch (error) {
      setMessage({ type: 'danger', text: error.response?.data?.message || t('manageMenus.orderSaveFailed') });
      await fetchAll();
    }
  }, [fetchAll, invalidateSidebar, isFiltered]);

  const destroySortables = useCallback(() => {
    sortableInstances.current.forEach((instance) => {
      try { instance.destroy(); } catch { /* ignore */ }
    });
    sortableInstances.current = [];
  }, []);

  useEffect(() => {
    destroySortables();
    if (loading || isFiltered || menus.length === 0 || !listRef.current) return undefined;

    const nestedSortables = listRef.current.querySelectorAll('.sortable-list');
    // Bind parent root ul as well
    const containers = [listRef.current, ...Array.from(nestedSortables)];
    containers.forEach((el) => {
      const s = new Sortable(el, {
        group: 'nested',
        handle: '.handle',
        animation: 150,
        fallbackOnBody: true,
        swapThreshold: 0.65,
        ghostClass: 'sortable-ghost',
        onEnd: handleSortEnd,
      });
      sortableInstances.current.push(s);
    });

    return destroySortables;
  }, [menus, loading, isFiltered, treeRevision, collapsedNodes, handleSortEnd, destroySortables]);

  const childCountMap = useMemo(() => {
    const map = new Map();
    menus.forEach((m) => {
      if (m.parent_id) {
        const key = String(m.parent_id);
        map.set(key, (map.get(key) || 0) + 1);
      }
    });
    return map;
  }, [menus]);

  const handleDelete = useCallback(async (menu) => {
    const childrenCount = childCountMap.get(String(menu.id)) || 0;
    const title = childrenCount > 0
      ? t('manageMenus.deleteWithChildrenConfirm').replace('{count}', String(childrenCount))
      : t('manageMenus.deleteConfirm');

    if (await confirmAction({ title, danger: true })) {
      try {
        await deleteMenu(menu.id, 'promote');
        setMessage({ type: 'warning', text: t('manageMenus.deleted') });
        invalidateSidebar();
        await fetchAll();
      } catch (error) {
        setMessage({ type: 'danger', text: error.response?.data?.message || t('manageMenus.deleteFailed') });
      }
    }
  }, [childCountMap, fetchAll, invalidateSidebar]);

  const toggleVisibility = useCallback(async (menu) => {
    try {
      const nextVisible = !isMenuVisible(menu);
      await saveMenu({
        ...menu,
        is_visible: nextVisible,
      });
      setMessage({ type: 'success', text: nextVisible ? t('manageMenus.published') : t('manageMenus.hidden') });
      invalidateSidebar();
      await fetchAll();
    } catch (error) {
      setMessage({ type: 'danger', text: error.response?.data?.message || t('manageMenus.visibilityFailed') });
    }
  }, [fetchAll, invalidateSidebar]);

  const moveSibling = useCallback(async (menu, direction) => {
    const siblings = menus
      .filter((m) => (menu.parent_id ? String(m.parent_id) === String(menu.parent_id) : !m.parent_id))
      .sort((a, b) => (a.sort_order - b.sort_order) || (a.id - b.id));

    const idx = siblings.findIndex((s) => s.id === menu.id);
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || targetIdx < 0 || targetIdx >= siblings.length) return;

    const reordered = [...siblings];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    const baseOffset = menu.parent_id ? (Number(menu.parent_id) * 1000) : 0;
    const payload = reordered.map((s, i) => ({
      id: s.id,
      parent_id: s.parent_id || null,
      sort_order: baseOffset + (i + 1) * 10,
    }));

    try {
      await updateMenuOrder(payload);
      setMessage({ type: 'success', text: t('manageMenus.orderSaved') });
      invalidateSidebar();
      await fetchAll();
    } catch (error) {
      setMessage({ type: 'danger', text: error.response?.data?.message || t('manageMenus.orderSaveFailed') });
    }
  }, [fetchAll, invalidateSidebar, menus]);

  const openModal = useCallback((menu = null, preset = null) => {
    setPermError('');
    setShowIconPicker(false);
    if (menu) {
      setIsEdit(true);
      setFormData({
        id: menu.id || '',
        menu_name: menu.menu_name || '',
        link: menu.link || '',
        icon: menu.icon || '',
        permission_column: menu.permission_column || '',
        category: menu.category || '',
        sort_order: menu.sort_order || 0,
        parent_id: menu.parent_id || '',
        is_visible: isMenuVisible(menu),
      });
    } else {
      setIsEdit(false);
      setFormData({
        ...EMPTY_FORM,
        ...(preset || {}),
      });
    }
    setShowModal(true);
  }, []);

  const handleDuplicate = useCallback((menu) => {
    openModal(null, {
      menu_name: `${menu.menu_name || ''} (${t('manageMenus.duplicateSuffix')})`.trim(),
      link: menu.link || '',
      icon: menu.icon || '',
      permission_column: menu.permission_column || '',
      category: menu.category || '',
      sort_order: (Number(menu.sort_order) || 0) + 1,
      parent_id: menu.parent_id || '',
      is_visible: isMenuVisible(menu),
    });
  }, [openModal]);

  const handleAddSubmenu = useCallback((parentMenu) => {
    openModal(null, {
      parent_id: parentMenu.id,
      category: parentMenu.category || '',
      permission_column: parentMenu.permission_column || '',
    });
  }, [openModal]);

  const knownPermissionSet = useMemo(() => {
    const set = new Set(['all_access', 'system.all_access']);
    (catalog.permissions || []).forEach((p) => {
      if (p.key) set.add(p.key);
      if (p.alias) set.add(p.alias);
    });
    menus.forEach((m) => {
      if (m.permission_column) set.add(m.permission_column);
    });
    return set;
  }, [catalog.permissions, menus]);

  const handleModalSubmit = async (e) => {
    e.preventDefault();
    const permKey = String(formData.permission_column || '').trim();
    if (!/^[a-z0-9_.-]{2,100}$/i.test(permKey)) {
      setPermError('Permission key may only contain letters, numbers, underscores, dots, or hyphens.');
      return;
    }

    setPermError('');
    setSaving(true);
    try {
      const payload = {
        ...formData,
        id: isEdit ? parseInt(formData.id, 10) : null,
        parent_id: formData.parent_id ? parseInt(formData.parent_id, 10) : null,
        sort_order: parseInt(formData.sort_order, 10) || 0,
      };

      await saveMenu(payload);
      setMessage({ type: 'success', text: isEdit ? t('manageMenus.updated') : t('manageMenus.created') });
      setShowModal(false);
      invalidateSidebar();
      await fetchAll();
    } catch (error) {
      console.error('Submit Error:', error);
      setMessage({ type: 'danger', text: error.response?.data?.message || t('manageMenus.operationFailed') });
    } finally {
      setSaving(false);
    }
  };

  const handleNameChange = (e) => {
    const val = e.target.value;
    setFormData((prev) => {
      const next = { ...prev, menu_name: val };
      if (!isEdit && !prev.id && !prev.permission_column) {
        const slug = val.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
        if (slug) next.permission_column = `p_${slug}`;
      }
      return next;
    });
  };

  const stats = useMemo(() => {
    const total = menus.length;
    const root = menus.filter((m) => !m.parent_id).length;
    const sub = total - root;
    const visible = menus.filter(isMenuVisible).length;
    const hidden = total - visible;
    return { total, root, sub, visible, hidden };
  }, [menus]);

  const uniqueCategories = useMemo(() => {
    const dbCats = menus.map((m) => (m.category || '').trim()).filter(Boolean);
    return [...new Set([...(catalog.categories || []), ...dbCats])].sort((a, b) => a.localeCompare(b));
  }, [catalog.categories, menus]);

  const activeCategories = useMemo(() => {
    const cats = menus.map((m) => (m.category || '').trim()).filter(Boolean);
    return [...new Set(cats)].sort((a, b) => a.localeCompare(b));
  }, [menus]);

  const parentOptions = useMemo(() => {
    return menus
      .filter((m) => !m.parent_id)
      .sort((a, b) => (a.menu_name || '').localeCompare(b.menu_name || ''));
  }, [menus]);

  const itemMatchesSelf = useCallback((item) => {
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch = !q
      || (item.menu_name || '').toLowerCase().includes(q)
      || (item.link || '').toLowerCase().includes(q)
      || (item.category || '').toLowerCase().includes(q)
      || (item.permission_column || '').toLowerCase().includes(q);

    const matchesCategory = categoryFilter === 'ALL'
      || (item.category || '').trim() === categoryFilter;

    const vis = isMenuVisible(item);
    const matchesVisibility = visibilityFilter === 'ALL'
      || (visibilityFilter === 'VISIBLE' && vis)
      || (visibilityFilter === 'HIDDEN' && !vis);

    return matchesSearch && matchesCategory && matchesVisibility;
  }, [categoryFilter, searchTerm, visibilityFilter]);

  const itemOrDescendantMatches = useCallback((item, depth = 0) => {
    if (depth > 10) return false;
    if (itemMatchesSelf(item)) return true;
    const children = menus.filter((m) => String(m.parent_id) === String(item.id));
    return children.some((child) => itemOrDescendantMatches(child, depth + 1));
  }, [itemMatchesSelf, menus]);

  const toggleCollapseNode = (id) => {
    setCollapsedNodes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const collapseAll = () => {
    const next = {};
    menus.forEach((m) => {
      if ((childCountMap.get(String(m.id)) || 0) > 0) next[m.id] = true;
    });
    setCollapsedNodes(next);
  };

  const expandAll = () => setCollapsedNodes({});

  const renderMenuItems = useCallback((parentId = null, depth = 0) => {
    if (depth > 10) return null;

    let items = menus.filter((m) => {
      if (parentId === null) return !m.parent_id;
      return String(m.parent_id) === String(parentId);
    });

    if (isFiltered) {
      items = items.filter((item) => itemOrDescendantMatches(item, depth));
    }

    if (items.length === 0) return null;

    items.sort((a, b) => (a.sort_order - b.sort_order) || (a.id - b.id));

    return items.map((m, index) => {
      const visible = isMenuVisible(m);
      const childCount = childCountMap.get(String(m.id)) || 0;
      const isCollapsed = Boolean(collapsedNodes[m.id]);

      return (
        <li className="menu-item" data-id={m.id} key={m.id}>
          <div className={`mm-row ${visible ? '' : 'is-hidden-menu'}`}>
            <div className="mm-row-left">
              <i
                className={`fas fa-grip-vertical mm-drag-handle handle ${isFiltered ? 'is-disabled' : ''}`}
                title={isFiltered ? t('manageMenus.dragDisabledHint') : t('manageMenus.dragToReorder')}
              />
              {childCount > 0 ? (
                <button
                  type="button"
                  className="mm-collapse-btn"
                  onClick={() => toggleCollapseNode(m.id)}
                  aria-label="Toggle submenus"
                >
                  <i className={`fas fa-chevron-${isCollapsed ? 'right' : 'down'}`} />
                </button>
              ) : (
                <span style={{ width: '24px', flexShrink: 0 }} aria-hidden="true" />
              )}
              <div className="mm-icon-box">
                <i className={`fa-solid ${m.icon || 'fa-circle'}`} />
              </div>
              <div className="mm-details">
                <div className="mm-name-line">
                  <span className="mm-name">{m.menu_name}</span>
                </div>
                <div className="mm-meta-line">
                  <span className="mm-mono">{m.link || '#!'}</span>
                  {m.category && (
                    <>
                      <span className="mm-sep" aria-hidden="true">·</span>
                      <span>{m.category}</span>
                    </>
                  )}
                  {m.permission_column && (
                    <>
                      <span className="mm-sep" aria-hidden="true">·</span>
                      <span className="mm-mono">{m.permission_column}</span>
                    </>
                  )}
                  {childCount > 0 && (
                    <>
                      <span className="mm-sep" aria-hidden="true">·</span>
                      <span className="mm-tabular">{childCount} {t('manageMenus.subMenus')}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="mm-row-right">
              <span className="mm-order-label mm-mono">#{m.sort_order ?? 0}</span>
              <span className={`mm-state-text ${visible ? 'is-visible' : 'is-hidden'}`}>
                {visible ? t('manageMenus.visibleLabel') : t('manageMenus.hiddenLabel')}
              </span>
              <div className="mm-action-group">
                <button
                  type="button"
                  className="mm-icon-btn"
                  disabled={index === 0}
                  onClick={() => moveSibling(m, 'up')}
                  title={t('manageMenus.moveUp')}
                >
                  <i className="fas fa-arrow-up" />
                </button>
                <button
                  type="button"
                  className="mm-icon-btn"
                  disabled={index === items.length - 1}
                  onClick={() => moveSibling(m, 'down')}
                  title={t('manageMenus.moveDown')}
                >
                  <i className="fas fa-arrow-down" />
                </button>
                {!m.parent_id && (
                  <button
                    type="button"
                    className="mm-icon-btn"
                    onClick={() => handleAddSubmenu(m)}
                    title={t('manageMenus.addSubmenu')}
                  >
                    <i className="fas fa-folder-plus" />
                  </button>
                )}
                <button
                  type="button"
                  className={`mm-icon-btn ${visible ? 'is-visible' : 'is-hidden'}`}
                  onClick={() => toggleVisibility(m)}
                  title={visible ? t('manageMenus.hideFromSidebar') : t('manageMenus.showInSidebar')}
                >
                  <i className={`fas ${visible ? 'fa-eye' : 'fa-eye-slash'}`} />
                </button>
                <button
                  type="button"
                  className="mm-icon-btn"
                  onClick={() => handleDuplicate(m)}
                  title={t('manageMenus.duplicateMenu')}
                >
                  <i className="fas fa-copy" />
                </button>
                <button
                  type="button"
                  className="mm-icon-btn"
                  onClick={() => openModal(m)}
                  title={t('manageMenus.editMenu')}
                >
                  <i className="fas fa-pen" />
                </button>
                <button
                  type="button"
                  className="mm-icon-btn is-danger"
                  onClick={() => handleDelete(m)}
                  title={t('manageMenus.deleteMenu')}
                >
                  <i className="fas fa-trash-can" />
                </button>
              </div>
            </div>
          </div>

          {!isCollapsed && (
            <ul className="sortable-list nested-list">
              {renderMenuItems(m.id, depth + 1)}
            </ul>
          )}
        </li>
      );
    });
  }, [
    childCountMap,
    collapsedNodes,
    handleAddSubmenu,
    handleDelete,
    handleDuplicate,
    isFiltered,
    itemOrDescendantMatches,
    menus,
    moveSibling,
    openModal,
    toggleVisibility,
  ]);

  const renderedTree = useMemo(() => renderMenuItems(null, 0), [renderMenuItems]);

  const resetFilters = () => {
    setSearchTerm('');
    setCategoryFilter('ALL');
    setVisibilityFilter('ALL');
  };

  const permTrimmed = String(formData.permission_column || '').trim();
  const isPermRecognized = !permTrimmed || knownPermissionSet.has(permTrimmed);

  return (
    <div className="mm-page fade-in">
      <div className="mm-container">
        <header className="mm-header">
          <div className="mm-header-left">
            <div className="mm-header-icon">
              <i className="fas fa-sitemap" />
            </div>
            <div>
              <h1 className="mm-title">{t('manageMenus.title')}</h1>
              <p className="mm-subtitle">{t('manageMenus.subtitle')}</p>
            </div>
          </div>

          <div className="mm-header-actions">
            <button type="button" className="mm-btn" onClick={fetchAll} disabled={loading}>
              <i className={`fas fa-arrows-rotate ${loading ? 'fa-spin' : ''}`} />
              <span>{t('manageMenus.refresh')}</span>
            </button>
            <button type="button" className="mm-btn mm-btn-primary" onClick={() => openModal()}>
              <i className="fas fa-plus" />
              <span>{t('manageMenus.createNew')}</span>
            </button>
          </div>
        </header>

        <section className="mm-stats-grid" aria-label="Menu summary">
          <button
            type="button"
            className={`mm-stat-card is-clickable ${visibilityFilter === 'ALL' ? 'is-active' : ''}`}
            onClick={() => setVisibilityFilter('ALL')}
          >
            <span className="mm-stat-label">{t('manageMenus.totalMenus')}</span>
            <span className="mm-stat-value mm-tabular">{stats.total}</span>
          </button>
          <div className="mm-stat-card">
            <span className="mm-stat-label">{t('manageMenus.rootMenus')}</span>
            <span className="mm-stat-value mm-tabular">{stats.root}</span>
          </div>
          <div className="mm-stat-card">
            <span className="mm-stat-label">{t('manageMenus.subMenus')}</span>
            <span className="mm-stat-value mm-tabular">{stats.sub}</span>
          </div>
          <button
            type="button"
            className={`mm-stat-card is-clickable ${visibilityFilter === 'VISIBLE' ? 'is-active' : ''}`}
            onClick={() => setVisibilityFilter(visibilityFilter === 'VISIBLE' ? 'ALL' : 'VISIBLE')}
          >
            <span className="mm-stat-label">{t('manageMenus.visibleMenus')}</span>
            <span className="mm-stat-value mm-tabular is-success">{stats.visible}</span>
          </button>
          <button
            type="button"
            className={`mm-stat-card is-clickable ${visibilityFilter === 'HIDDEN' ? 'is-active' : ''}`}
            onClick={() => setVisibilityFilter(visibilityFilter === 'HIDDEN' ? 'ALL' : 'HIDDEN')}
          >
            <span className="mm-stat-label">{t('manageMenus.hiddenMenus')}</span>
            <span className="mm-stat-value mm-tabular is-danger">{stats.hidden}</span>
          </button>
        </section>

        {message && (
          <div className={`mm-feedback is-${message.type}`} role="status">
            <span>
              <i className={`fas fa-${message.type === 'success' ? 'check-circle' : message.type === 'warning' ? 'circle-info' : 'triangle-exclamation'} me-2`} />
              {message.text}
            </span>
            <button type="button" className="mm-search-clear" onClick={() => setMessage(null)} style={{ position: 'static', transform: 'none' }}>
              <i className="fas fa-times" />
            </button>
          </div>
        )}

        <section className="mm-toolbar">
          <div className="mm-toolbar-top">
            <div className="mm-search-wrap">
              <i className="fas fa-search mm-search-icon" />
              <input
                type="text"
                className="mm-search-input"
                placeholder={t('manageMenus.searchPlaceholder')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              {searchTerm && (
                <button type="button" className="mm-search-clear" onClick={() => setSearchTerm('')}>
                  <i className="fas fa-times" />
                </button>
              )}
            </div>

            <div className="mm-toolbar-controls">
              <div className="mm-segmented">
                <button
                  type="button"
                  className={`mm-seg-btn ${visibilityFilter === 'ALL' ? 'active' : ''}`}
                  onClick={() => setVisibilityFilter('ALL')}
                >
                  {t('manageMenus.allStates')}
                </button>
                <button
                  type="button"
                  className={`mm-seg-btn ${visibilityFilter === 'VISIBLE' ? 'active' : ''}`}
                  onClick={() => setVisibilityFilter('VISIBLE')}
                >
                  {t('manageMenus.onlyVisible')}
                </button>
                <button
                  type="button"
                  className={`mm-seg-btn ${visibilityFilter === 'HIDDEN' ? 'active' : ''}`}
                  onClick={() => setVisibilityFilter('HIDDEN')}
                >
                  {t('manageMenus.onlyHidden')}
                </button>
              </div>

              <button type="button" className="mm-btn" onClick={expandAll}>
                <i className="fas fa-angles-down" />
                <span>{t('manageMenus.expandAll')}</span>
              </button>
              <button type="button" className="mm-btn" onClick={collapseAll}>
                <i className="fas fa-angles-up" />
                <span>{t('manageMenus.collapseAll')}</span>
              </button>
            </div>
          </div>

          {activeCategories.length > 0 && (
            <div className="mm-segmented">
              <button
                type="button"
                className={`mm-seg-btn ${categoryFilter === 'ALL' ? 'active' : ''}`}
                onClick={() => setCategoryFilter('ALL')}
              >
                {t('manageMenus.allCategories')}
              </button>
              {activeCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`mm-seg-btn ${categoryFilter === cat ? 'active' : ''}`}
                  onClick={() => setCategoryFilter(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="mm-tree-panel">
          <div className="mm-tip-banner">
            <i className={`fas ${isFiltered ? 'fa-filter' : 'fa-circle-info'}`} />
            <span>
              {isFiltered ? (
                t('manageMenus.dragDisabledHint')
              ) : (
                <>
                  <strong>{t('manageMenus.tipLabel')}</strong> {t('manageMenus.tipText')}
                </>
              )}
            </span>
          </div>

          {loading ? (
            <div className="d-flex flex-column gap-2" aria-label={t('manageMenus.loadingStructure')}>
              <div className="mm-skeleton-row" />
              <div className="mm-skeleton-row" />
              <div className="mm-skeleton-row" />
              <div className="mm-skeleton-row" />
            </div>
          ) : !renderedTree || renderedTree.length === 0 ? (
            <div className="mm-empty">
              <i className="fas fa-folder-open" />
              <div>
                <strong>{t('manageMenus.noMenusMatch')}</strong>
                <p className="mb-0 small">{t('manageMenus.noMenusMatchDesc')}</p>
              </div>
              <div className="d-flex gap-2">
                {isFiltered && (
                  <button type="button" className="mm-btn" onClick={resetFilters}>
                    {t('manageMenus.resetFilters')}
                  </button>
                )}
                <button type="button" className="mm-btn mm-btn-primary" onClick={() => openModal()}>
                  <i className="fas fa-plus" />
                  <span>{t('manageMenus.createNew')}</span>
                </button>
              </div>
            </div>
          ) : (
            <ul className="sortable-list" ref={listRef} key={treeRevision}>
              {renderedTree}
            </ul>
          )}
        </section>
      </div>

      <Modal
        show={showModal}
        onHide={() => setShowModal(false)}
        size="lg"
        centered
        backdrop="static"
        dialogClassName="mm-modal"
      >
        <Modal.Header closeButton>
          <Modal.Title>{isEdit ? t('manageMenus.modifyEntry') : t('manageMenus.newConfig')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <form onSubmit={handleModalSubmit}>
            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label">{t('manageMenus.displayName')}</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder={t('manageMenus.displayNamePlaceholder')}
                  value={formData.menu_name}
                  onChange={handleNameChange}
                  maxLength={100}
                  required
                />
              </div>
              <div className="col-md-6">
                <label className="form-label">{t('manageMenus.securityIdentifier')}</label>
                <input
                  type="text"
                  className="form-control mm-mono"
                  list="permission-catalog-list"
                  value={formData.permission_column}
                  onChange={(e) => {
                    setFormData({ ...formData, permission_column: e.target.value });
                    setPermError('');
                  }}
                  required
                />
                <datalist id="permission-catalog-list">
                  {Array.from(knownPermissionSet).sort().map((key) => (
                    <option key={key} value={key} />
                  ))}
                </datalist>
                {permError ? (
                  <small className="text-danger mt-1 d-block" role="alert">{permError}</small>
                ) : !isPermRecognized ? (
                  <small className="text-warning mt-1 d-block">{t('manageMenus.unknownPermWarning')}</small>
                ) : (
                  <small className="form-text d-block">{t('manageMenus.permCatalogHint')}</small>
                )}
              </div>

              <div className="col-md-7">
                <label className="form-label">{t('manageMenus.navUrl')}</label>
                <div className="input-group">
                  <span className="input-group-text"><i className="fas fa-link" /></span>
                  <input
                    type="text"
                    className="form-control mm-mono"
                    placeholder={t('manageMenus.navUrlPlaceholder')}
                    value={formData.link}
                    onChange={(e) => setFormData({ ...formData, link: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="col-md-5">
                <label className="form-label">{t('manageMenus.icon')}</label>
                <div className="input-group">
                  <span className="input-group-text" style={{ width: '44px', justifyContent: 'center' }}>
                    <i className={`fa-solid ${formData.icon || 'fa-circle'}`} />
                  </span>
                  <input
                    type="text"
                    className="form-control mm-mono"
                    placeholder={t('manageMenus.iconPlaceholder')}
                    value={formData.icon}
                    onChange={(e) => setFormData({ ...formData, icon: e.target.value })}
                  />
                  <button
                    type="button"
                    className="mm-btn"
                    onClick={() => setShowIconPicker((v) => !v)}
                    title={t('manageMenus.pickIcon')}
                  >
                    <i className="fas fa-icons" />
                  </button>
                </div>
                <small className="form-text d-block">{t('manageMenus.iconHint')}</small>
              </div>

              {showIconPicker && (
                <div className="col-12">
                  <div className="mm-icon-picker-panel">
                    {(catalog.icons || FALLBACK_ICONS).map((ic) => (
                      <button
                        key={ic}
                        type="button"
                        className={`mm-icon-choice ${formData.icon === ic ? 'active' : ''}`}
                        onClick={() => {
                          setFormData((prev) => ({ ...prev, icon: ic }));
                          setShowIconPicker(false);
                        }}
                        title={ic}
                      >
                        <i className={`fa-solid ${ic}`} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="col-md-6">
                <label className="form-label">{t('manageMenus.categoryGrouping')}</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder={t('manageMenus.categoryPlaceholder')}
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  list="category-suggestions"
                  required
                />
                <datalist id="category-suggestions">
                  {uniqueCategories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>

              <div className="col-md-6">
                <label className="form-label">{t('manageMenus.placement')}</label>
                <select
                  className="form-select"
                  value={formData.parent_id}
                  onChange={(e) => setFormData({ ...formData, parent_id: e.target.value })}
                >
                  <option value="">{t('manageMenus.rootLevel')}</option>
                  {parentOptions.map((p) => (
                    <option key={p.id} value={p.id} disabled={Number(p.id) === Number(formData.id)}>
                      {p.menu_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-md-6">
                <label className="form-label">{t('manageMenus.priority')}</label>
                <input
                  type="number"
                  className="form-control mm-tabular"
                  value={formData.sort_order}
                  onChange={(e) => setFormData({ ...formData, sort_order: parseInt(e.target.value, 10) || 0 })}
                />
              </div>

              <div className="col-md-6 d-flex align-items-end pb-1">
                <div className="form-check form-switch">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    id="isVisible"
                    checked={Boolean(formData.is_visible)}
                    onChange={(e) => setFormData({ ...formData, is_visible: e.target.checked })}
                  />
                  <label className="form-check-label fw-semibold ms-2" htmlFor="isVisible">
                    {t('manageMenus.publishSidebar')}
                  </label>
                </div>
              </div>
            </div>

            <div className="d-flex justify-content-end gap-2 mt-4 pt-3 border-top">
              <Button variant="secondary" className="px-4" onClick={() => setShowModal(false)} disabled={saving}>
                {t('manageMenus.cancel')}
              </Button>
              <Button type="submit" variant="primary" className="px-4" disabled={saving}>
                {saving ? '...' : t('manageMenus.saveConfig')}
              </Button>
            </div>
          </form>
        </Modal.Body>
      </Modal>
    </div>
  );
};

export default ManageMenus;
