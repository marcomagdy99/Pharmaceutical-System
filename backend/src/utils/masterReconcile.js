'use strict';

function stableSerialize(val) {
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  if (typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return '[' + val.map(stableSerialize).join(',') + ']';
  const keys = Object.keys(val).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableSerialize(val[k])).join(',') + '}';
}

function normalizeScalar(val) {
  if (val === undefined || val === null || val === '') return null;
  return val;
}

/**
 * Pure comparator between a blob entity array and a normalized table array.
 * Returns counts plus at most `maxSamples` (default 20) samples of each diff kind.
 */
function diffEntity(blobRows, tableRows, keyFields = [], options = {}) {
  const maxSamples = Number.isInteger(options.maxSamples) && options.maxSamples > 0
    ? options.maxSamples
    : 20;

  const blobList = Array.isArray(blobRows) ? blobRows : [];
  const tableList = Array.isArray(tableRows) ? tableRows : [];

  const blobMap = new Map();
  for (const row of blobList) {
    if (row && row.id != null) blobMap.set(String(row.id), row);
  }
  const tableMap = new Map();
  for (const row of tableList) {
    if (row && row.id != null) tableMap.set(String(row.id), row);
  }

  const onlyInBlob = [];
  const onlyInTable = [];
  const fieldDiffs = [];
  let onlyInBlobCount = 0;
  let onlyInTableCount = 0;
  let fieldDiffCount = 0;

  for (const [id, bRow] of blobMap.entries()) {
    if (!tableMap.has(id)) {
      onlyInBlobCount++;
      if (onlyInBlob.length < maxSamples) onlyInBlob.push(id);
      continue;
    }
    const tRow = tableMap.get(id);
    const diffs = {};
    let hasDiff = false;
    for (const f of keyFields) {
      const fieldName = typeof f === 'string' ? f : f.name;
      const bVal = normalizeScalar(typeof f === 'object' && f.blobKey ? bRow[f.blobKey] : bRow[fieldName]);
      const tVal = normalizeScalar(typeof f === 'object' && f.tableKey ? tRow[f.tableKey] : tRow[fieldName]);
      const bNorm = (typeof bVal === 'string' && typeof tVal === 'string') ? bVal.trim() : bVal;
      const tNorm = (typeof bVal === 'string' && typeof tVal === 'string') ? tVal.trim() : tVal;
      const same = (typeof bNorm === 'object' || typeof tNorm === 'object')
        ? stableSerialize(bNorm) === stableSerialize(tNorm)
        : String(bNorm) === String(tNorm);
      if (!same) {
        diffs[fieldName] = { blob: bVal, table: tVal };
        hasDiff = true;
      }
    }
    if (hasDiff) {
      fieldDiffCount++;
      if (fieldDiffs.length < maxSamples) {
        fieldDiffs.push({ id, fields: diffs });
      }
    }
  }

  for (const id of tableMap.keys()) {
    if (!blobMap.has(id)) {
      onlyInTableCount++;
      if (onlyInTable.length < maxSamples) onlyInTable.push(id);
    }
  }

  return {
    blobCount: blobMap.size,
    tableCount: tableMap.size,
    counts: {
      onlyInBlob: onlyInBlobCount,
      onlyInTable: onlyInTableCount,
      fieldDiffs: fieldDiffCount
    },
    onlyInBlob,
    onlyInTable,
    fieldDiffs
  };
}

module.exports = {
  diffEntity
};
