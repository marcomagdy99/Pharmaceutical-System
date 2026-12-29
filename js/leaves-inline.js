(function() {
                try {
                  var u = JSON.parse(sessionStorage.getItem('pharmaUser') || localStorage.getItem('pharmaUser') || '{}');
                  if (u && u.name) {
                    var rb = document.getElementById('currentUserRoleBadge');
                    var nd = document.getElementById('currentUserNameDisplay');
                    if (rb) rb.textContent = u.role ? u.role.toUpperCase() : '';
                    if (nd) nd.textContent = u.name;
                  }
                } catch(e) {}
              })();
(function() {
              try {
                var u = JSON.parse(sessionStorage.getItem('pharmaUser') || localStorage.getItem('pharmaUser') || '{}');
                var r = (u.role || '').toLowerCase();
                if (r === 'hr' || r === 'admin') {
                  var s1 = document.getElementById('hrHolidaySection');
                  var s2 = document.getElementById('hrAllLeavesSection');
                  if (s1) s1.style.display = 'flex';
                  if (s2) s2.style.display = 'flex';
                }
              } catch(e) {}
            })();
