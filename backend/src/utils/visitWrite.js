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

module.exports = {
  summarizeVisitWrite
};
