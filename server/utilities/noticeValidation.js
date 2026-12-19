const NOTICE_CATEGORIES = new Set(['general', 'it_security', 'operations', 'policy', 'hr', 'billing']);
const NOTICE_PRIORITIES = new Set(['normal', 'important', 'urgent']);
const NOTICE_STATUSES = new Set(['draft', 'published', 'archived']);
const AUDIENCE_TYPES = new Set(['everyone', 'roles', 'departments', 'users']);

const badRequest = (message) => {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
};

const normalizeDate = (value, fieldName) => {
  if (value === undefined || value === null || value === '') return null;
  const date = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw badRequest(`${fieldName} must use YYYY-MM-DD format`);
  }
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw badRequest(`${fieldName} is not a valid date`);
  }
  return date;
};

const normalizeDateTime = (value, fieldName) => {
  if (value === undefined || value === null || value === '') return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw badRequest(`${fieldName} is not a valid date/time`);
  return parsed.toISOString();
};

const normalizeTargetIds = (value) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('audience_ids must be an array');
  if (value.length > 200) throw badRequest('A notice can target at most 200 entries');

  const ids = [...new Set(value.map((item) => String(item ?? '').trim()).filter(Boolean))];
  if (ids.some((item) => item.length > 160)) throw badRequest('An audience identifier is too long');
  return ids;
};

const normalizeReferenceNo = (value) => {
  if (value === undefined || value === null) return null;
  const ref = String(value).trim();
  if (!ref) return null;
  if (ref.length > 100) throw badRequest('Reference number must be 100 characters or fewer');
  return ref;
};

const normalizeNoticeInput = (input = {}) => {
  const title = String(input.title || '').trim();
  const content = String(input.content || '').trim();
  if (!title) throw badRequest('Notice title is required');
  if (title.length > 200) throw badRequest('Notice title must be 200 characters or fewer');
  if (!content) throw badRequest('Notice content is required');
  if (content.length > 20000) throw badRequest('Notice content must be 20,000 characters or fewer');

  const referenceNo = normalizeReferenceNo(input.reference_no);

  const category = String(input.category || 'general').trim().toLowerCase();
  if (!NOTICE_CATEGORIES.has(category)) throw badRequest('Invalid notice category');

  const priority = String(input.priority || 'normal').trim().toLowerCase();
  if (!NOTICE_PRIORITIES.has(priority)) throw badRequest('Invalid notice priority');

  const status = String(input.status || 'draft').trim().toLowerCase();
  if (!NOTICE_STATUSES.has(status)) throw badRequest('Invalid notice status');

  const audienceType = String(input.audience_type || 'everyone').trim().toLowerCase();
  if (!AUDIENCE_TYPES.has(audienceType)) throw badRequest('Invalid notice audience');

  const effectiveDate = normalizeDate(input.effective_date, 'effective_date');
  const expiresAt = normalizeDate(input.expires_at, 'expires_at');
  if (effectiveDate && expiresAt && expiresAt < effectiveDate) {
    throw badRequest('Expiry date cannot be earlier than the effective date');
  }

  const publishAt = normalizeDateTime(input.publish_at, 'publish_at');
  let audienceIds = normalizeTargetIds(input.audience_ids);
  if (audienceType === 'everyone') audienceIds = [];
  if (audienceType !== 'everyone' && audienceIds.length === 0) {
    throw badRequest('Select at least one audience target');
  }
  if ((audienceType === 'roles' || audienceType === 'users') &&
      audienceIds.some((id) => !/^\d+$/.test(id) || Number(id) < 1)) {
    throw badRequest('Role and user audience identifiers must be positive numeric IDs');
  }

  return {
    reference_no: referenceNo,
    title,
    content,
    category,
    priority,
    status,
    audience_type: audienceType,
    audience_ids: audienceIds,
    effective_date: effectiveDate,
    expires_at: expiresAt,
    publish_at: publishAt,
    is_pinned: input.is_pinned === true || input.is_pinned === 'true' || input.is_pinned === 1,
    show_popup: input.show_popup === true || input.show_popup === 'true' || input.show_popup === 1,
  };
};

module.exports = {
  NOTICE_CATEGORIES,
  NOTICE_PRIORITIES,
  NOTICE_STATUSES,
  AUDIENCE_TYPES,
  normalizeDate,
  normalizeDateTime,
  normalizeReferenceNo,
  normalizeNoticeInput,
};
