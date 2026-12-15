// Lightweight webhook notifier for critical errors and security alerts.
// Uses MONITOR_WEBHOOK_URL (optional env var) with per-key 60s cooldown so
// error bursts never overwhelm downstream Slack/Discord/Telegram/n8n endpoints.

const COOLDOWN_MS = 60 * 1000;
const recentKeys = new Map();

const shouldSend = (key) => {
  const now = Date.now();
  const prev = recentKeys.get(key);
  if (prev && now - prev < COOLDOWN_MS) return false;
  recentKeys.set(key, now);
  if (recentKeys.size > 500) {
    for (const [k, ts] of recentKeys.entries()) {
      if (now - ts >= COOLDOWN_MS) recentKeys.delete(k);
    }
  }
  return true;
};

const notifyCriticalAlert = (payload = {}) => {
  const webhookUrl = String(process.env.MONITOR_WEBHOOK_URL || '').trim();
  if (!webhookUrl) return false;

  const dedupeKey = String(payload.key || payload.title || 'alert').slice(0, 160);
  if (!shouldSend(dedupeKey)) return false;

  const body = {
    text: `[${String(payload.severity || 'alert').toUpperCase()}] ${payload.title || 'System Alert'}: ${String(payload.message || '').slice(0, 400)}`,
    ...payload,
    timestamp: new Date().toISOString(),
  };

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
    Promise.resolve(
      fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        ...(controller ? { signal: controller.signal } : {}),
      }),
    )
      .catch(() => {})
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
    return true;
  } catch (_) {
    return false;
  }
};

module.exports = { notifyCriticalAlert, shouldSend };
