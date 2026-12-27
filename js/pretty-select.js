/* Pretty select: enhances native <select> with a searchable sheet.
   Keeps the native element as the source of truth (value + change event),
   so existing code keeps working unchanged. */
(function () {
  'use strict';
  if (window.__prettySelect) return;
  window.__prettySelect = true;

  var style = document.createElement('style');
  style.textContent = [
    '.ps-wrap{position:relative;display:inline-block;width:100%}',
    '.ps-btn{width:100%;text-align:left;display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer}',
    '.ps-btn .ps-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.ps-btn .ps-chev{flex-shrink:0;opacity:.6;font-size:.75em}',
    '.ps-overlay{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:3000;display:flex;align-items:flex-end;justify-content:center}',
    '@media(min-width:768px){.ps-overlay{align-items:center}}',
    '.ps-sheet{background:var(--surface-card,#fff);color:var(--text-primary,#111);width:100%;max-width:480px;max-height:80vh;display:flex;flex-direction:column;border-radius:16px 16px 0 0;overflow:hidden}',
    '@media(min-width:768px){.ps-sheet{border-radius:16px}}',
    '.ps-head{padding:14px 16px;border-bottom:1px solid var(--border-main,#e2e8f0)}',
    '.ps-title{font-weight:700;font-size:15px;margin-bottom:10px}',
    '.ps-search{width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border-main,#cbd5e1);background:var(--surface-subtle,#f8fafc);color:inherit;font-size:14px;box-sizing:border-box}',
    '.ps-list{overflow-y:auto}',
    '.ps-group{padding:10px 16px 4px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-muted,#64748b);font-weight:700}',
    '.ps-row{display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--border-main,#e2e8f0);cursor:pointer}',
    '.ps-row:hover{background:var(--surface-hover,#f1f5f9)}',
    '.ps-row.sel{background:var(--primary-surface,#eff6ff)}',
    '.ps-avatar{width:36px;height:36px;border-radius:50%;background:var(--primary-surface,#dbeafe);color:var(--primary,#0d6efd);display:flex;align-items:center;justify-content:center;font-weight:700;flex-shrink:0}',
    '.ps-name{font-size:14px;font-weight:600}',
    '.ps-sub{font-size:12px;color:var(--text-muted,#64748b)}',
    '.ps-check{margin-left:auto;color:var(--primary,#0d6efd);font-weight:800}',
    '.ps-empty{padding:24px 16px;text-align:center;color:var(--text-muted,#64748b)}'
  ].join('');
  document.head.appendChild(style);

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function splitLabel(text) {
    var m = String(text).match(/^(.*?)\s*\(([^()]*)\)\s*$/);
    if (m && m[1].trim()) return { name: m[1].trim(), sub: m[2].trim() };
    return { name: String(text).trim(), sub: '' };
  }

  function openSheet(select) {
    var overlay = document.createElement('div');
    overlay.className = 'ps-overlay';
    var label = select.getAttribute('aria-label') || 'Select';
    overlay.innerHTML =
      '<div class="ps-sheet" role="dialog" aria-label="' + esc(label) + '">' +
      '<div class="ps-head"><div class="ps-title">' + esc(label) + '</div>' +
      '<input class="ps-search" type="search" placeholder="Search..."></div>' +
      '<div class="ps-list"></div></div>';
    document.body.appendChild(overlay);
    var list = overlay.querySelector('.ps-list');
    var search = overlay.querySelector('.ps-search');

    function render(filter) {
      var q = (filter || '').trim().toLowerCase();
      var html = '';
      var shown = 0;
      Array.prototype.forEach.call(select.children, function (child) {
        if (child.tagName === 'OPTGROUP') {
          var rows = '';
          Array.prototype.forEach.call(child.children, function (opt) {
            if (q && opt.textContent.toLowerCase().indexOf(q) === -1) return;
            rows += rowHtml(opt);
            shown++;
          });
          if (rows) html += '<div class="ps-group">' + esc(child.label) + '</div>' + rows;
        } else if (child.tagName === 'OPTION') {
          if (q && child.textContent.toLowerCase().indexOf(q) === -1) return;
          html += rowHtml(child);
          shown++;
        }
      });
      list.innerHTML = shown ? html : '<div class="ps-empty">No results</div>';
      Array.prototype.forEach.call(list.querySelectorAll('.ps-row'), function (row) {
        row.addEventListener('click', function () {
          select.value = row.getAttribute('data-value');
          select.dispatchEvent(new Event('change', { bubbles: true }));
          syncButton(select);
          close();
        });
      });
    }
    function rowHtml(opt) {
      var parts = splitLabel(opt.textContent);
      var initial = (parts.name || '?').charAt(0).toUpperCase();
      var sel = opt.value === select.value;
      return '<div class="ps-row' + (sel ? ' sel' : '') + '" data-value="' + esc(opt.value) + '">' +
        '<div class="ps-avatar">' + esc(initial) + '</div>' +
        '<div><div class="ps-name">' + esc(parts.name) + '</div>' +
        (parts.sub ? '<div class="ps-sub">' + esc(parts.sub) + '</div>' : '') + '</div>' +
        (sel ? '<div class="ps-check">✓</div>' : '') + '</div>';
    }
    function close() { overlay.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onKey);
    search.addEventListener('input', function () { render(search.value); });
    render('');
    if (window.innerWidth >= 768) search.focus();
  }

  function syncButton(select) {
    var btn = select.__psBtn;
    if (!btn) return;
    var opt = select.options[select.selectedIndex];
    btn.querySelector('.ps-label').textContent = opt ? opt.textContent : '';
    btn.disabled = select.disabled;
  }

  function enhance(select) {
    if (select.__psBtn || select.multiple || select.size > 1) return;
    var wrap = document.createElement('span');
    wrap.className = 'ps-wrap';
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    select.style.setProperty('display', 'none', 'important');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ps-btn ' + (select.className || '');
    btn.innerHTML = '<span class="ps-label"></span><span class="ps-chev">▾</span>';
    wrap.appendChild(btn);
    select.__psBtn = btn;
    btn.addEventListener('click', function () { if (!select.disabled) openSheet(select); });
    select.addEventListener('change', function () { syncButton(select); });
    new MutationObserver(function () { syncButton(select); }).observe(select, { childList: true, subtree: true, attributes: true });
    syncButton(select);
  }

  function scan(root) {
    (root || document).querySelectorAll('select').forEach(enhance);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { scan(); });
  else scan();
  new MutationObserver(function (muts) {
    muts.forEach(function (m) {
      m.addedNodes.forEach(function (n) {
        if (n.nodeType === 1) {
          if (n.tagName === 'SELECT') enhance(n);
          else if (n.querySelectorAll) scan(n);
        }
      });
    });
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
