window.addEventListener('load', function () {
        var loadSales = function () {
          if (window.PharmLazy) window.PharmLazy.loadReport('distributors-sales', 'js/distributors-sales.js').then(function () {
            try { if (typeof populateUploadControls === 'function') populateUploadControls(); } catch (e) {}
            try { if (typeof renderMappedAliases === 'function') renderMappedAliases(); } catch (e) {}
          }).catch(function () {});
        };
        if ('requestIdleCallback' in window) requestIdleCallback(loadSales, { timeout: 2000 });
        else setTimeout(loadSales, 300);
      });
