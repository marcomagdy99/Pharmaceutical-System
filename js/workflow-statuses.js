/**
 * The client's copy of the server's status list (backend/src/utils/workflowStatuses.js).
 *
 * The client displays the chain; it never decides it. This file exists so the screens can
 * name a status without inventing one, and tests/test_workflow_state_machine.js asserts
 * the two lists are identical so they cannot drift apart.
 */
(function () {
  const STATUS_ROLES = Object.freeze({
    pending: ['district_manager'],
    pending_dm: ['district_manager'],
    pending_lm: ['line_manager'],
    pending_bu: ['business_unit'],
    pending_pm: ['product_manager'],
    pending_hr: ['hr'],
    pending_shared: ['business_unit', 'line_manager'],
    pending_admin: ['admin'],
    approved: ['hr', 'admin'],
    disbursed: [],
    rejected: [],
    cancelled: [],
    canceled: []
  });

  const TERMINAL_STATUSES = Object.freeze(['approved', 'rejected', 'cancelled', 'canceled', 'disbursed']);

  const WORKFLOW_CHAINS = Object.freeze({
    expenses: ['pending_dm', 'pending_lm', 'pending_hr'],
    marketingServices: ['pending_pm', 'pending_bu'],
    services: ['pending_dm', 'pending_lm', 'pending_bu'],
    commercialServices: ['pending_dm', 'pending_lm', 'pending_bu'],
    leaves: ['pending_dm', 'pending_lm', 'pending_hr'],
  gpsRequests: ['pending_dm', 'pending_lm', 'pending_bu'],
  accountLocationRequests: ['pending_dm', 'pending_lm', 'pending_bu'],
  rescheduleRequests: ['pending_dm', 'pending_lm', 'pending_bu']
  });

  window.WorkflowStatuses = Object.freeze({
    STATUS_ROLES,
    TERMINAL_STATUSES,
    WORKFLOW_CHAINS
  });
})();
