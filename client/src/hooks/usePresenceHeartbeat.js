import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import apiClient from '../config/axiosConfig';

// Low-load presence heartbeat:
// - Active visible tab: pings every 60 seconds.
// - Hidden/background tab: backs off to 3 minutes, pauses after 5 min hidden.
// - Route changes: debounced 2s, capped to at most 1 extra ping per 10s.
// - Tab close (pagehide): sends lightweight beacon/keepalive offline marker.
const VISIBLE_INTERVAL_MS = 60 * 1000;
const HIDDEN_INTERVAL_MS = 3 * 60 * 1000;
const HIDDEN_PAUSE_AFTER_MS = 5 * 60 * 1000;
const ROUTE_DEBOUNCE_MS = 2000;
const MIN_PING_GAP_MS = 10 * 1000;
const IDLE_THRESHOLD_MS = 2 * 60 * 1000;

const isInIframe = () => {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
};

export default function usePresenceHeartbeat(enabled = true) {
  const location = useLocation();
  const pathnameRef = useRef(location.pathname || '/');
  const lastActivityRef = useRef(Date.now());
  const lastPingAtRef = useRef(0);
  const hiddenSinceRef = useRef(document.hidden ? Date.now() : null);

  useEffect(() => {
    pathnameRef.current = location.pathname || '/';
  }, [location.pathname]);

  useEffect(() => {
    if (!enabled) return undefined;

    let stopped = false;
    let timerId = null;

    const sendHeartbeat = async (force = false) => {
      if (stopped) return;
      const now = Date.now();
      if (!force && now - lastPingAtRef.current < MIN_PING_GAP_MS) return;

      const isVisible = !document.hidden;
      if (!isVisible && hiddenSinceRef.current && now - hiddenSinceRef.current > HIDDEN_PAUSE_AFTER_MS) {
        return; // Stop polling background tabs abandoned for > 5 min.
      }

      lastPingAtRef.current = now;
      const activeAgoMs = Math.max(0, now - lastActivityRef.current);
      const isActive = isVisible && activeAgoMs <= IDLE_THRESHOLD_MS;

      try {
        await apiClient.post(
          '/api/auth/heartbeat',
          {
            current_page: pathnameRef.current,
            is_tab_visible: isVisible,
            is_active: isActive,
            active_ago_ms: activeAgoMs,
          },
          { _skipAuthRedirect: false },
        );
      } catch (err) {
        const status = Number(err?.response?.status || 0);
        if (status === 401 || status === 403) {
          stopped = true;
        }
        // Ignore transient network failures so presence never interrupts work.
      }
    };

    const scheduleNext = () => {
      if (stopped) return;
      if (timerId) window.clearTimeout(timerId);
      const delay = document.hidden ? HIDDEN_INTERVAL_MS : VISIBLE_INTERVAL_MS;
      timerId = window.setTimeout(async () => {
        await sendHeartbeat(false);
        scheduleNext();
      }, delay);
    };

    const recordUserActivity = () => {
      const now = Date.now();
      if (now - lastActivityRef.current > 2000) {
        lastActivityRef.current = now;
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        hiddenSinceRef.current = Date.now();
        scheduleNext();
      } else {
        hiddenSinceRef.current = null;
        lastActivityRef.current = Date.now();
        sendHeartbeat(false);
        scheduleNext();
      }
    };

    const handlePageHide = () => {
      const baseUrl = import.meta.env.VITE_API_URL || '';
      const url = `${baseUrl}/api/auth/presence-offline`;
      try {
        const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
        if (isInIframe()) {
          headers['X-Preview-Iframe'] = '1';
          const iframeToken = sessionStorage.getItem('preview_iframe_token');
          if (iframeToken) headers.Authorization = `Bearer ${iframeToken}`;
        }
        // Use keepalive fetch when possible so custom auth/preview headers stay intact.
        if (typeof window.fetch === 'function') {
          window.fetch(url, {
            method: 'POST',
            headers,
            body: '{}',
            credentials: 'include',
            keepalive: true,
          }).catch(() => {});
        } else if (typeof navigator.sendBeacon === 'function') {
          const blob = new Blob(['{}'], { type: 'application/json' });
          navigator.sendBeacon(url, blob);
        }
      } catch {
        // Best-effort offline beacon only.
      }
    };

    // Initial ping shortly after mount (after /api/auth/me warms cookie/cache).
    const initialTimer = window.setTimeout(() => {
      sendHeartbeat(true);
      scheduleNext();
    }, 1500);

    const events = ['pointerdown', 'keydown', 'scroll', 'focus'];
    events.forEach((evt) => window.addEventListener(evt, recordUserActivity, { passive: true }));
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      stopped = true;
      window.clearTimeout(initialTimer);
      if (timerId) window.clearTimeout(timerId);
      events.forEach((evt) => window.removeEventListener(evt, recordUserActivity));
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [enabled]);

  // Report route changes gently (debounced + rate-capped) so admins can see current page.
  useEffect(() => {
    if (!enabled) return undefined;
    const t = window.setTimeout(() => {
      const now = Date.now();
      if (document.hidden || now - lastPingAtRef.current < MIN_PING_GAP_MS) return;
      lastPingAtRef.current = now;
      apiClient
        .post(
          '/api/auth/heartbeat',
          {
            current_page: location.pathname || '/',
            is_tab_visible: !document.hidden,
            is_active: now - lastActivityRef.current <= IDLE_THRESHOLD_MS,
            active_ago_ms: Math.max(0, now - lastActivityRef.current),
          },
          { _skipAuthRedirect: true },
        )
        .catch(() => {});
    }, ROUTE_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [enabled, location.pathname]);
}
