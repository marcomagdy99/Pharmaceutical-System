'use strict';

const JSON_ARRAY_COLUMNS = new Set(['shares', 'history', 'products', 'product_ids', 'productIds', 'approved_by', 'approvedBy']);
const JSON_OBJECT_COLUMNS = new Set(['approvals']);
const NUMERIC_COLUMNS = new Set(['amount', 'cost', 'days', 'shareAmount', 'sharePercent']);
const DATE_ONLY_COLUMNS = new Set(['startDate', 'endDate', 'expenseDate', 'serviceDate', 'date']);

function snakeToCamel(key) {
  return String(key).replace(/_([a-z0-9])/gi, (_, ch) => ch.toUpperCase());
}

function parseJsonValue(val, fallback) {
  if (val == null) return fallback;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return fallback;
    try {
      return JSON.parse(trimmed);
    } catch (_) {
      return fallback;
    }
  }
  return val;
}

function formatDateField(val) {
  if (val == null) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const str = String(val);
  return /^\d{4}-\d{2}-\d{2}/.test(str) ? str.slice(0, 10) : str;
}

function formatTimestampField(val) {
  if (val == null) return null;
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function mapGenericSnakeRow(row) {
  if (!row || typeof row !== 'object') return {};
  const out = {};
  for (const [rawKey, rawVal] of Object.entries(row)) {
    const camelKey = snakeToCamel(rawKey);
    let val = rawVal;
    if (JSON_ARRAY_COLUMNS.has(rawKey) || JSON_ARRAY_COLUMNS.has(camelKey)) {
      const parsed = parseJsonValue(rawVal, []);
      val = Array.isArray(parsed) ? parsed : [];
    } else if (JSON_OBJECT_COLUMNS.has(rawKey) || JSON_OBJECT_COLUMNS.has(camelKey)) {
      const parsed = parseJsonValue(rawVal, {});
      val = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } else if (NUMERIC_COLUMNS.has(camelKey) && rawVal !== null && rawVal !== undefined && rawVal !== '') {
      const num = Number(rawVal);
      val = Number.isFinite(num) ? num : rawVal;
    } else if (DATE_ONLY_COLUMNS.has(camelKey)) {
      val = formatDateField(rawVal);
    } else if (camelKey === 'createdAt' || camelKey === 'updatedAt') {
      val = formatTimestampField(rawVal);
    }
    out[camelKey] = val;
  }
  return out;
}

function mapShareRow(share) {
  if (!share || typeof share !== 'object') return share;
  const mapped = mapGenericSnakeRow(share);
  if (!Array.isArray(mapped.approvedBy)) {
    mapped.approvedBy = [];
  }
  return mapped;
}

function mapLeafRow(row) {
  const mapped = mapGenericSnakeRow(row);
  if (!mapped.approvals || typeof mapped.approvals !== 'object' || Array.isArray(mapped.approvals)) {
    mapped.approvals = {};
  }
  return mapped;
}

function mapExpenseRow(row) {
  const mapped = mapGenericSnakeRow(row);
  if (mapped.date === undefined && mapped.expenseDate !== undefined) {
    mapped.date = mapped.expenseDate;
  }
  if (!Array.isArray(mapped.history)) {
    mapped.history = [];
  }
  return mapped;
}

function mapServiceRow(row) {
  const mapped = mapGenericSnakeRow(row);
  if (mapped.date === undefined && mapped.serviceDate !== undefined) {
    mapped.date = mapped.serviceDate;
  }
  if (mapped.isShared !== undefined) {
    mapped.isShared = Boolean(mapped.isShared);
  }
  if (Array.isArray(mapped.shares)) {
    mapped.shares = mapped.shares.map(mapShareRow);
  } else {
    mapped.shares = [];
  }
  if (!Array.isArray(mapped.history)) {
    mapped.history = [];
  }
  return mapped;
}

module.exports = {
  mapLeafRow,
  mapLeaveRow: mapLeafRow,
  mapExpenseRow,
  mapServiceRow,
  mapShareRow
};
