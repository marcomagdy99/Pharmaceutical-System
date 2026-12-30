/**
 * @file distributors-inline.js
 * @description Cold-load guard for the lazy distributors-sales.js module.
 * Early clicks / inline handlers and the ?tab=import deep link used to hit
 * undefined functions (or vanish) while the module was still loading.
 * Calls are queued here and replayed in order once it arrives; a load
 * failure shows a visible message with a retry instead of a dead page.
 */
(function () {
  var queue = [];
  var ready = false;
  var loading = false;

  window.__distSalesReady = false;

  var QUEUED_FUNCTIONS = [
    "switchDistTab",
    "triggerExcelUpload",
    "handleExcelUpload",
    "switchAliasTab",
    "handleAliasSearch",
    "handleAliasDistFilter",
    "handleHistorySearch",
    "handleHistoryDistFilter",
    "openPharmacyOverrideModal",
    "savePharmacyOverride",
    "deletePharmacyOverride",
    "togglePovrMode",
    "addPovrSplitRow",
    "togglePovrMonthPicker",
    "saveEditedAlias",
    "openEditAreaAlias",
    "openEditProductAlias",
    "unlinkAreaAlias",
    "unlinkProductAlias",
    "deleteImportBatch",
    "handleMappingFileSelected",
    "resetMappingUpload",
    "saveMapping",
    "renderPendingAreas",
    "renderPendingProducts",
    "renderMappedAliases",
    "renderImportBatches",
    "populateUploadControls",
  ];

  QUEUED_FUNCTIONS.forEach(function (name) {
    if (typeof window[name] === "function") return;
    window[name] = function () {
      queue.push({ name: name, args: Array.prototype.slice.call(arguments) });
      loadSalesModule();
    };
  });

  document.addEventListener("click", function (e) {
    if (ready) return;
    var btn = e.target && e.target.closest ? e.target.closest("[data-dist-action]") : null;
    if (!btn) return;
    queue.push({ element: btn });
    loadSalesModule();
  }, true);

  function showLoadError() {
    var host = document.getElementById("pageContent") || document.body;
    if (!host || document.getElementById("distSalesLoadError")) return;
    var box = document.createElement("div");
    box.id = "distSalesLoadError";
    box.className = "alert alert-danger d-flex justify-content-between align-items-center";
    box.setAttribute("role", "alert");
    var text = document.createElement("span");
    text.textContent = "The Distributors import tools failed to load. Check your connection and try again.";
    var retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn btn-sm btn-outline-danger";
    retry.textContent = "Retry";
    retry.addEventListener("click", function () {
      box.remove();
      loadSalesModule();
    });
    box.appendChild(text);
    box.appendChild(retry);
    host.insertBefore(box, host.firstChild);
    if (typeof window.showToast === "function") {
      window.showToast("Distributors import tools failed to load.", "error");
    }
  }

  function replayQueue() {
    var pending = queue;
    queue = [];
    pending.forEach(function (item) {
      try {
        if (item.element) {
          if (document.contains(item.element)) item.element.click();
        } else if (typeof window[item.name] === "function") {
          window[item.name].apply(null, item.args);
        }
      } catch (err) {
        console.error("distributors queued call failed:", item.name || "click", err);
      }
    });
  }

  function loadSalesModule() {
    if (ready || loading) return;
    if (!window.PharmLazy || typeof window.PharmLazy.loadReport !== "function") return;
    loading = true;
    window.PharmLazy.loadReport("distributors-sales", "js/distributors-sales.js")
      .then(function () {
        loading = false;
        ready = true;
        window.__distSalesReady = true;
        var errBox = document.getElementById("distSalesLoadError");
        if (errBox) errBox.remove();
        try { if (typeof window.populateUploadControls === "function") window.populateUploadControls(); } catch (e) {}
        try { if (typeof window.renderPendingAreas === "function") window.renderPendingAreas(); } catch (e) {}
        try { if (typeof window.renderPendingProducts === "function") window.renderPendingProducts(); } catch (e) {}
        try { if (typeof window.renderMappedAliases === "function") window.renderMappedAliases(); } catch (e) {}
        try { if (typeof window.renderImportBatches === "function") window.renderImportBatches(); } catch (e) {}
        replayQueue();
        try {
          var params = new URLSearchParams(window.location.search);
          if ((params.get("tab") === "import" || window.location.hash === "#import") &&
              typeof window.switchDistTab === "function") {
            window.switchDistTab("import");
          }
        } catch (e) {}
      })
      .catch(function (err) {
        loading = false;
        console.error("distributors-sales failed to load:", err);
        showLoadError();
      });
  }
  window.loadDistributorsSalesModule = loadSalesModule;
  window.queueDistSalesCall = function (name, args) {
    queue.push({ name: name, args: args || [] });
    loadSalesModule();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadSalesModule);
  } else {
    loadSalesModule();
  }
  window.addEventListener("load", loadSalesModule);
})();
