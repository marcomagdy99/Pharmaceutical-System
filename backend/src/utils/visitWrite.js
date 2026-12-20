'use strict';

function summarizeVisitWrite(insertedRow, existingRow) {
  if (insertedRow) {
    return {
      status: 201,
      body: { data: insertedRow }
    };
  }
  return {
    status: 200,
    body: {
      data: existingRow || null,
      duplicate: true
    }
  };
}

function visitUpsertOutcome(rowCount) {
  if (Number(rowCount) === 0) {
    return {
      ok: false,
      status: 409,
      body: {
        error: 'Visit belongs to another rep; not updated.',
        code: 'VISIT_REP_MISMATCH'
      }
    };
  }
  return { ok: true, status: 200 };
}

module.exports = {
  summarizeVisitWrite,
  visitUpsertOutcome
};
