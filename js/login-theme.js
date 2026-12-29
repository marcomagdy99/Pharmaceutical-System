function updateLoginThemeUI(theme) {
        var icon = document.getElementById('themeToggleIcon');
        var text = document.getElementById('themeToggleText');
        if (icon) icon.innerHTML = theme === 'dark' ? '<svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>' : '<svg class="header-svg-icon" viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
        if (text) {
          text.textContent = theme === 'dark' ? 'Light' : 'Dark';
        }
      }
      window.updateLoginThemeUI = updateLoginThemeUI;
      window.toggleLoginTheme = function() {
        var cur = document.documentElement.getAttribute('data-theme') || 'light';
        var next = cur === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        if (document.body) document.body.setAttribute('data-theme', next);
        try {
          localStorage.setItem('pharmaTheme', next);
        } catch (e) {}
        updateLoginThemeUI(next);
      };

      window.showLoginForm = function(dept) {
        var dv = document.getElementById('departmentView');
        var lb = document.getElementById('loginBox');
        if (dv) dv.style.display = 'none';
        if (lb) lb.style.display = 'block';
        if (typeof window.onDeptSelected === 'function') {
          window.onDeptSelected(dept);
        }
      };
      window.showDepartmentSelection = function() {
        var dv = document.getElementById('departmentView');
        var lb = document.getElementById('loginBox');
        if (lb) lb.style.display = 'none';
        if (dv) dv.style.display = 'block';
      };
      document.addEventListener('DOMContentLoaded', function() {
        var cur = document.documentElement.getAttribute('data-theme') || localStorage.getItem('pharmaTheme') || 'light';
        updateLoginThemeUI(cur);
        if (typeof applyBrandSettingsSync === 'function') applyBrandSettingsSync();
      });

      function applyBrandSettingsSync() {
        try {
          var raw = localStorage.getItem("pharma_company_settings");
          if (!raw) {
            var rawMaster = localStorage.getItem("pharma_master_data");
            if (rawMaster) {
              var p = JSON.parse(rawMaster);
              if (p && p.companySettings) raw = JSON.stringify(p.companySettings);
            }
          }
          if (raw) {
            var settings = JSON.parse(raw);
            var brand = settings && settings.branding;
            if (brand) {
              var safeImgRe = /^(https?:\/\/|images\/[a-zA-Z0-9._\-\/]+$|\.\/|\/|data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+\/=]+$)/i;
              if (brand.logoUrl && safeImgRe.test(String(brand.logoUrl).trim())) {
                document.querySelectorAll(".login-logo-img, .brand-panel-logo").forEach(function(img) {
                  img.src = brand.logoUrl;
                });
              }
              var right = document.getElementById("loginRightPanel") || document.querySelector(".login-right");
              if (right && brand.gradient && /^linear-gradient\(\s*\d{1,3}deg(?:\s*,\s*#[0-9a-fA-F]{3,8}(?:\s+\d{1,3}%)?){2,4}\s*\)$/.test(String(brand.gradient).trim())) {
                right.style.background = brand.gradient;
              }
              var tagline = document.getElementById("brandTagline");
              if (tagline) {
                var t = brand.taglineEn || brand.taglineAr || brand.tagline || "";
                if (t) tagline.textContent = t;
              }
              var desc = document.getElementById("brandDesc");
              if (desc) {
                var d = brand.descEn || brand.descAr || brand.desc || "";
                if (d) desc.textContent = d;
              }
            }
          }
        } catch (e) {}
      }
      window.applyBrandSettingsSync = applyBrandSettingsSync;
