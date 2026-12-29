/**
 * @file lazy-libs.js
 * @description On-demand loader for heavy libraries (perf batch 2).
 * Pages no longer download xlsx / Chart.js / egypt-bricks-data up front;
 * the first action that actually needs one loads it (versioned, cached by
 * the service worker afterwards) and later calls reuse the same promise.
 */
(function (w) {
  "use strict";
  var promises = {};

  function load(key, src, isReady) {
    if (isReady()) return Promise.resolve(true);
    if (promises[key]) return promises[key];
    promises[key] = new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-lazy-lib="' + key + '"]');
      var script = existing || document.createElement("script");
      script.addEventListener("load", function () { resolve(true); }, { once: true });
      script.addEventListener("error", function () {
        delete promises[key];
        if (script.parentNode) script.parentNode.removeChild(script);
        reject(new Error("Failed to load " + src));
      }, { once: true });
      if (!existing) {
        script.src = src + "?v=" + (w.PHARMA_VERSION || "v2.3.21");
        script.setAttribute("data-lazy-lib", key);
        document.head.appendChild(script);
      }
    });
    return promises[key];
  }

  w.PharmLazy = {
    loadXLSX: function () {
      return load("xlsx", "js/xlsx.full.min.js", function () {
        return typeof w.XLSX !== "undefined";
      });
    },
    loadChart: function () {
      return load("chart", "js/chart.umd.min.js", function () {
        return typeof w.Chart !== "undefined";
      });
    },
    loadReport: function (key, src) {
      return load("report-" + key, src, function () { return false; });
    },
    loadBricks: function () {
      return load("bricks", "js/egypt-bricks-data.js", function () {
        return typeof w.EGYPT_MASTER_BRICKS !== "undefined";
      });
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
