/**
 * @file interactive-charts.js
 * @description Centralized Chart.js visual analytics engine for PharmaCare.
 * Provides interactive charts for:
 * 1. Monthly Sales vs Target Trend (Bar & Line combo)
 * 2. Doctor Classes & Hospitals Distribution (Donut Chart)
 * 3. Doctor Coverage Radial Gauge (Semi-donut Speedometer)
 *
 * Supports bilingual Arabic/English, dark mode, responsive containers, and auto-cleanup of canvas instances.
 */

(function () {
  'use strict';

  // Active chart instances tracker to prevent canvas reuse conflicts
  const activeCharts = {};
  const renderSeq = {};

  /**
   * Checks if current theme is dark mode.
   */
  function isDarkMode() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ||
           document.body.classList.contains('dark-theme');
  }

  /**
   * Safely destroys an existing chart instance on a canvas.
   * @param {string} canvasId 
   */
  function destroyExistingChart(canvasId) {
    if (activeCharts[canvasId]) {
      try {
        activeCharts[canvasId].destroy();
      } catch (e) {
        console.warn('Could not destroy chart instance from registry:', e);
      }
      delete activeCharts[canvasId];
    }
    // Defensive protection: if Chart.js maintains an attached instance on the DOM canvas, destroy it too
    if (typeof Chart !== 'undefined' && typeof Chart.getChart === 'function') {
      try {
        const existing = Chart.getChart(canvasId);
        if (existing) {
          existing.destroy();
        }
      } catch (e) {
        console.warn('Could not destroy chart via Chart.getChart:', e);
      }
    }
  }

  /**
   * Month names helper for charts (English-only standard).
   */
  const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /**
   * Ensures Chart.js is loaded, with dynamic fallback if script was blocked or delayed.
   */
  function showChartEmptyState(canvasId, message) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !canvas.parentNode) return;
    canvas.style.display = 'none';
    let el = canvas.parentNode.querySelector('.dash-chart-empty');
    if (!el) {
      el = document.createElement('div');
      el.className = 'dash-chart-empty';
      canvas.parentNode.appendChild(el);
    }
    el.textContent = message;
    el.style.display = '';
  }

  function clearChartEmptyState(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || !canvas.parentNode) return;
    canvas.style.display = '';
    const el = canvas.parentNode.querySelector('.dash-chart-empty');
    if (el) el.style.display = 'none';
  }

  // Chart.js loads only when a canvas for it actually exists on the page;
  // a load failure shows an empty-state message, not a blank box.
  function ensureChartJs(canvasId, callback) {
    if (!document.getElementById(canvasId)) return;
    if (typeof Chart !== 'undefined') { clearChartEmptyState(canvasId); callback(); return; }
    const onFail = (err) => {
      console.error('Failed to load chart.umd.min.js:', err);
      showChartEmptyState(canvasId, 'Chart could not load. Please refresh the page.');
    };
    if (window.PharmLazy) {
      window.PharmLazy.loadChart().then(() => { clearChartEmptyState(canvasId); callback(); }).catch(onFail);
      return;
    }
    const script = document.createElement('script');
    script.src = 'js/chart.umd.min.js';
    script.addEventListener('load', () => { clearChartEmptyState(canvasId); callback(); }, { once: true });
    script.addEventListener('error', onFail, { once: true });
    document.head.appendChild(script);
  }

  /**
   * 1. Render Sales vs Target Monthly Trend (Combined Bar & Line)
   * @param {string} canvasId - Canvas element ID
   * @param {Object} options - Options containing monthly data arrays or custom config
   */
  function renderSalesTargetTrendChart(canvasId, options = {}) {
    if (!document.getElementById(canvasId)) return;
    if (options.noData) {
      destroyExistingChart(canvasId);
      showChartEmptyState(canvasId, 'No Data');
      return;
    }
    const seq = (renderSeq[canvasId] || 0) + 1;
    renderSeq[canvasId] = seq;
    ensureChartJs(canvasId, () => {
      if (renderSeq[canvasId] !== seq) return;
      const canvas = document.getElementById(canvasId);
      if (!canvas) return;
      const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
      if (!ctx) return;

      destroyExistingChart(canvasId);

      const dark = isDarkMode();
      const textColor = dark ? '#cbd5e1' : '#475569';
      const gridColor = dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(226, 232, 240, 0.6)';

      const labels = options.labels || MONTH_LABELS;
      const targets = options.targets || new Array(labels.length).fill(0);
      const actuals = options.actuals || new Array(labels.length).fill(0);

      const achievements = options.achievements || actuals.map((act, i) => {
        const tgt = targets[i] || 0;
        return tgt > 0 ? Math.round((act / tgt) * 100) : 0;
      });

      const chart = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: labels,
          datasets: [
            {
              type: 'bar',
              label: 'Actual Sales (EGP)',
              data: actuals,
              backgroundColor: 'rgba(37, 99, 235, 0.85)',
              borderColor: '#2563eb',
              borderWidth: 1,
              borderRadius: 6,
              order: 2,
              yAxisID: 'y'
            },
            {
              type: 'bar',
              label: 'Target Sales (EGP)',
              data: targets,
              backgroundColor: dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(148, 163, 184, 0.55)',
              borderColor: '#94a3b8',
              borderWidth: 1,
              borderRadius: 6,
              order: 3,
              yAxisID: 'y'
            },
            {
              type: 'line',
              label: 'Achievement %',
              data: achievements,
              borderColor: '#10b981',
              backgroundColor: '#10b981',
              pointBackgroundColor: '#10b981',
              pointRadius: 4,
              pointHoverRadius: 6,
              tension: 0.3,
              borderWidth: 2.5,
              order: 1,
              yAxisID: 'y1'
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: {
            mode: 'index',
            intersect: false
          },
          plugins: {
            legend: {
              position: 'top',
              rtl: false,
              labels: {
                boxWidth: 12,
                color: textColor,
                font: {
                  family: 'Inter, sans-serif',
                  size: 11,
                  weight: '600'
                }
              }
            },
            tooltip: {
              rtl: false,
              callbacks: {
                label: function (context) {
                  let label = context.dataset.label || '';
                  if (label) label += ': ';
                  if (context.dataset.yAxisID === 'y1') {
                    label += (context.parsed.y != null ? context.parsed.y + '%' : '');
                  } else {
                    label += (context.parsed.y != null ? context.parsed.y.toLocaleString() + ' EGP' : '');
                  }
                  return label;
                }
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: {
                color: textColor,
                font: {
                  family: 'Inter, sans-serif',
                  size: 11
                }
              }
            },
            y: {
              type: 'linear',
              display: true,
              position: 'left',
              beginAtZero: true,
              grid: { color: gridColor },
              ticks: {
                color: textColor,
                font: { size: 10 },
                callback: function (val) {
                  if (Math.abs(val) >= 1000000) return (Math.round((val / 1000000) * 10) / 10) + 'M';
                  if (Math.abs(val) >= 1000) return (Math.round((val / 1000) * 10) / 10) + 'K';
                  return val;
                }
              }
            },
            y1: {
              type: 'linear',
              display: true,
              position: 'right',
              beginAtZero: true,
              grid: { drawOnChartArea: false },
              ticks: {
                color: textColor,
                font: { size: 10 },
                callback: function (val) {
                  return val + '%';
                }
              }
            }
          }
        }
      });

      activeCharts[canvasId] = chart;
    });
  }

  /**
   * 2. Render Doctor Classes & Hospitals Distribution (Donut Chart)
   * @param {string} canvasId - Canvas element ID
   * @param {number} classA - Count of Class A doctors
   * @param {number} classB - Count of Class B doctors
   * @param {number} hospitals - Count of Hospitals / Medical Centers
   */
  function renderDoctorClassesChart(canvasId, classA = 0, classB = 0, hospitals = 0) {
    if (!document.getElementById(canvasId)) return;
    const seq = (renderSeq[canvasId] || 0) + 1;
    renderSeq[canvasId] = seq;
    ensureChartJs(canvasId, () => {
      if (renderSeq[canvasId] !== seq) return;
      const canvas = document.getElementById(canvasId);
      if (!canvas) return;
      const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
      if (!ctx) return;

      destroyExistingChart(canvasId);

      const dark = isDarkMode();
      const textColor = dark ? '#cbd5e1' : '#475569';

      const labels = ['Class A', 'Class B', 'Hospitals'];

      const dataVals = [Number(classA) || 0, Number(classB) || 0, Number(hospitals) || 0];
      const total = dataVals.reduce((a, b) => a + b, 0);
      const hasData = total > 0;

      const chart = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: hasData ? labels : ['No Data'],
          datasets: [
            {
              data: hasData ? dataVals : [1],
              backgroundColor: hasData
                ? ['#10b981', '#3b82f6', '#8b5cf6']
                : [dark ? 'rgba(255, 255, 255, 0.12)' : '#e2e8f0'],
              borderColor: dark ? '#1e293b' : '#ffffff',
              borderWidth: 2,
              hoverOffset: hasData ? 6 : 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '62%',
          plugins: {
            legend: {
              position: 'bottom',
              rtl: false,
              labels: {
                boxWidth: 12,
                padding: 12,
                color: textColor,
                font: {
                  family: 'Inter, sans-serif',
                  size: 11,
                  weight: '600'
                }
              }
            },
            tooltip: {
              rtl: false,
              callbacks: {
                label: function (context) {
                  const val = total > 0 ? context.parsed : 0;
                  const pct = total > 0 ? Math.round((val / total) * 100) : 0;
                  return ' ' + context.label + ': ' + val + ' (' + pct + '%)';
                }
              }
            }
          }
        }
      });

      activeCharts[canvasId] = chart;
    });
  }

  /**
   * 3. Render Coverage Radial Gauge (Half-donut Speedometer)
   * @param {string} canvasId - Canvas element ID
   * @param {string} labelId - Element ID to display the large percentage
   * @param {number} coveragePct - Coverage percentage (0-100)
   */
  function renderCoverageGaugeChart(canvasId, labelId = null, coveragePct = 0) {
    const cleanPct = Math.min(100, Math.max(0, Math.round(Number(coveragePct) || 0)));
    const remainingPct = 100 - cleanPct;

    let gaugeColor = '#ef4444';
    if (cleanPct >= 80) {
      gaugeColor = '#10b981';
    } else if (cleanPct >= 50) {
      gaugeColor = '#c2410c';
    }

    // Always update label immediately regardless of Chart.js timing
    if (labelId) {
      const lbl = document.getElementById(labelId);
      if (lbl) {
        lbl.textContent = cleanPct + '%';
        lbl.style.color = gaugeColor;
      }
    }

    if (!document.getElementById(canvasId)) return;
    const seq = (renderSeq[canvasId] || 0) + 1;
    renderSeq[canvasId] = seq;
    ensureChartJs(canvasId, () => {
      if (renderSeq[canvasId] !== seq) return;
      const canvas = document.getElementById(canvasId);
      if (!canvas) return;
      const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
      if (!ctx) return;

      destroyExistingChart(canvasId);

      const dark = isDarkMode();

      const labels = ['Covered', 'Remaining'];

      const chart = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: labels,
          datasets: [
            {
              data: [cleanPct, remainingPct],
              backgroundColor: [gaugeColor, dark ? 'rgba(255, 255, 255, 0.1)' : '#e2e8f0'],
              borderWidth: 0,
              circumference: 180,
              rotation: -90
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '76%',
          plugins: {
            legend: {
              display: false
            },
            tooltip: {
              rtl: false,
              callbacks: {
                label: function (context) {
                  return ' ' + context.label + ': ' + context.parsed + '%';
                }
              }
            }
          }
        }
      });

      activeCharts[canvasId] = chart;
    });
  }

  /**
   * Destroys all active chart instances across canvases.
   */
  function destroyAllCharts() {
    Object.keys(activeCharts).forEach((canvasId) => {
      destroyExistingChart(canvasId);
    });
    if (typeof Chart !== 'undefined' && Chart.instances && typeof Chart.instances === 'object') {
      try {
        Object.keys(Chart.instances).forEach((id) => {
          try {
            if (Chart.instances[id] && typeof Chart.instances[id].destroy === 'function') {
              Chart.instances[id].destroy();
            }
          } catch (e) {}
        });
      } catch (e) {}
    }
  }

  // Export to window
  window.renderSalesTargetTrendChart = renderSalesTargetTrendChart;
  window.renderDoctorClassesChart = renderDoctorClassesChart;
  window.renderCoverageGaugeChart = renderCoverageGaugeChart;
  window.destroyAllCharts = destroyAllCharts;

  // Auto-refresh charts on Theme (Dark/Light) or Language changes
  function isVisibleEl(el) {
    return Boolean(el && el.style.display !== "none" && el.offsetParent !== null);
  }
  function refreshActiveCharts() {
    const user = typeof window.checkAuth === "function" ? window.checkAuth() : null;
    const hasDashboardChart = isVisibleEl(document.getElementById("dashSalesTrendChart")) ||
      Array.from(document.querySelectorAll('canvas[id^="dashLineTrend_"]')).some(isVisibleEl);
    if (user && typeof window.initDashboardCharts === "function" && hasDashboardChart) {
      window.initDashboardCharts(user);
    }
    const docRes = document.getElementById("doctorsResultsContainer");
    if (isVisibleEl(docRes) && typeof window.renderDoctorsReport === "function" && document.getElementById("repDoctorClassesChart")) {
      window.renderDoctorsReport();
    }
    const salesRes = document.getElementById("salesResultsContainer");
    if (isVisibleEl(salesRes) && typeof window.renderSalesReport === "function" && document.getElementById("salesReportTrendChart")) {
      window.renderSalesReport();
    }
    const achRes = document.getElementById("achievementsResultsContainer");
    if (isVisibleEl(achRes) && typeof window.renderAchievementsReport === "function" && document.getElementById("achSalesTrendChart")) {
      window.renderAchievementsReport();
    }
    const covRes = document.getElementById("coverageResultsContainer");
    if (isVisibleEl(covRes) && typeof window.renderCoverageReport === "function" && document.getElementById("repCoverageGaugeChart")) {
      window.renderCoverageReport();
    }
  }

  document.addEventListener("themeChanged", refreshActiveCharts);
  document.addEventListener("languageChanged", refreshActiveCharts);
})();