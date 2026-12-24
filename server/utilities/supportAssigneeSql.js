// Pure helpers for multi-technician ticket ownership checks.
// Used by technicianScope middleware, analytics, and unit tests.

const ADDITIONAL_TECH_EXISTS_SQL = (alias, paramRef) =>
  `EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(
      CASE
        WHEN jsonb_typeof(${alias}.additional_technician_ids) = 'array'
        THEN ${alias}.additional_technician_ids
        ELSE '[]'::jsonb
      END
    ) AS _extra_tech(uid)
    WHERE _extra_tech.uid ~ '^[0-9]{1,18}$'
      AND _extra_tech.uid::bigint = ${paramRef}
  )`;

const assignedToUserSql = (alias, paramRef) =>
  `(${alias}.assigned_to = ${paramRef} OR ${ADDITIONAL_TECH_EXISTS_SQL(alias, paramRef)})`;

const parseTechnicianIds = (ticket = {}) => {
  const ids = new Set();
  const primary = Number(ticket?.assigned_to);
  if (Number.isInteger(primary) && primary > 0) ids.add(primary);

  let extras = ticket?.additional_technician_ids;
  if (typeof extras === 'string') {
    try {
      extras = JSON.parse(extras);
    } catch {
      extras = [];
    }
  }
  if (Array.isArray(extras)) {
    for (const raw of extras) {
      const id = Number(raw);
      if (Number.isInteger(id) && id > 0) ids.add(id);
    }
  }
  return Array.from(ids);
};

const isUserAssignedToTicket = (ticket, userId) => {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0) return false;
  return parseTechnicianIds(ticket).includes(uid);
};

module.exports = {
  ADDITIONAL_TECH_EXISTS_SQL,
  assignedToUserSql,
  parseTechnicianIds,
  isUserAssignedToTicket,
};
