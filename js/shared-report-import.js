/**
 * @file shared-report-import.js
 * @description Excel/CSV bulk import engine and export utilities.
 * Extracted verbatim from shared-report.js; loaded after shared-report.js.
 */

// ============================================================================
// Section 14: Excel / CSV Bulk Import Engine (Admin Only)
// ============================================================================
// Global cache for parsed records awaiting import
let pendingDoctorsImport = [];
let pendingPharmaciesImport = [];

/**
 * Universal CSV Parser handling escaped commas and quotes
 */
function parseCSV(text) {
  const src = String(text || '').trim();
  if (!src) return [];
  const rows = [];
  let row = [];
  let currentCell = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const char = src[i];
    const nextChar = src[i + 1];
    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentCell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      row.push(currentCell.trim());
      currentCell = '';
    } else if ((char === '\r' || char === '\n') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') i++;
      row.push(currentCell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      currentCell = '';
    } else {
      currentCell += char;
    }
  }
  row.push(currentCell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]/g, ''));
  const data = [];
  for (let i = 1; i < rows.length; i++) {
    const values = rows[i];
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = values[idx] || '';
    });
    data.push(obj);
  }
  return data;
}

/**
 * Helper to download binary Base64 files as authentic XLSX
 */
function downloadBase64Excel(base64Data, filename) {
  try {
    const byteCharacters = atob(base64Data);
    const byteNumbers = new Array(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i++) {
      byteNumbers[i] = byteCharacters.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    const blob = new Blob([byteArray], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const link = document.createElement('a');
    const objUrl = URL.createObjectURL(blob);
    link.href = objUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
  } catch (err) {
    console.error('Download base64 failed, falling back to direct link:', err);
    const link = document.createElement('a');
    link.href = `templates/${filename}`;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

/**
 * Official Template Download Handlers
 */
function downloadDoctorsTemplate() {
  if (window.EXCEL_TEMPLATES && window.EXCEL_TEMPLATES.doctors) {
    downloadBase64Excel(window.EXCEL_TEMPLATES.doctors, 'PharmaCare_Doctors_Template.xlsx');
  } else {
    const link = document.createElement('a');
    link.href = 'templates/PharmaCare_Doctors_Template.xlsx';
    link.download = 'PharmaCare_Doctors_Template.xlsx';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}
window.downloadDoctorsTemplate = downloadDoctorsTemplate;

function downloadPharmaciesTemplate() {
  if (window.EXCEL_TEMPLATES && window.EXCEL_TEMPLATES.pharmacies) {
    downloadBase64Excel(window.EXCEL_TEMPLATES.pharmacies, 'PharmaCare_Pharmacies_Template.xlsx');
  } else {
    const link = document.createElement('a');
    link.href = 'templates/PharmaCare_Pharmacies_Template.xlsx';
    link.download = 'PharmaCare_Pharmacies_Template.xlsx';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}
window.downloadPharmaciesTemplate = downloadPharmaciesTemplate;

/**
 * Import Modal Controls & Handlers
 */
function openImportDoctorsModal() {
  const user = checkAuth();
  const isAdmin = window.isAdmin ? window.isAdmin(user) : ((user && user.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === 'function') {
      showToast('Permission Denied: Admin only.', 'error');
    }
    return;
  }
  const modal = document.getElementById('importDoctorsModal');
  if (modal) modal.style.display = 'flex';

  pendingDoctorsImport = [];
  const fileInput = document.getElementById('doctorsFileInput');
  if (fileInput) fileInput.value = '';
  const fileNameDisplay = document.getElementById('doctorsSelectedFileName');
  if (fileNameDisplay) {
    fileNameDisplay.style.display = 'none';
    fileNameDisplay.textContent = '';
  }
  const previewContainer = document.getElementById('doctorsPreviewContainer');
  if (previewContainer) previewContainer.style.display = 'none';
  const tableBody = document.getElementById('doctorsPreviewTableBody');
  if (tableBody) tableBody.innerHTML = '';
  const badges = document.getElementById('doctorsValidationBadges');
  if (badges) badges.innerHTML = '';
  const confirmBtn = document.getElementById('btnConfirmImportDoctors');
  if (confirmBtn) confirmBtn.disabled = true;
  const resultBox = document.getElementById('doctorsImportResult');
  if (resultBox) {
    resultBox.style.display = 'none';
    resultBox.innerHTML = '';
  }

  populateModalHierarchy('importDoctorsLmSelect', 'importDoctorsDmSelect', 'importDoctorsRepSelect');
}
window.openImportDoctorsModal = openImportDoctorsModal;

function closeImportDoctorsModal() {
  const modal = document.getElementById('importDoctorsModal');
  if (modal) modal.style.display = 'none';
  pendingDoctorsImport = [];
}
window.closeImportDoctorsModal = closeImportDoctorsModal;

function onDoctorsImportLmChange() {
  updateModalDMs('importDoctorsLmSelect', 'importDoctorsDmSelect', 'importDoctorsRepSelect');
}
window.onDoctorsImportLmChange = onDoctorsImportLmChange;

function onDoctorsImportDmChange() {
  updateModalReps('importDoctorsDmSelect', 'importDoctorsRepSelect');
}
window.onDoctorsImportDmChange = onDoctorsImportDmChange;

function onDoctorsImportRepChange() {
  const sel = document.getElementById('importDoctorsRepSelect');
  if (!sel || !Array.isArray(pendingDoctorsImport)) return;
  pendingDoctorsImport.forEach((r) => { if (!r.repFromFile) r.repId = sel.value || null; });
}
window.onDoctorsImportRepChange = onDoctorsImportRepChange;

function handleDoctorsFileSelected(event) {
  const file = event && event.target && event.target.files && event.target.files[0];
  if (!file) return;

  const fileNameDisplay = document.getElementById('doctorsSelectedFileName');
  if (fileNameDisplay) {
    fileNameDisplay.style.display = 'block';
    fileNameDisplay.textContent = file.name;
  }

  

  const processRows = (rows) => {
    if (!rows || !rows.length) {
      if (typeof showToast === 'function') {
        showToast('Selected file is empty or incompatible.', 'warning');
      }
      return;
    }

    const allUsers = getSharedReportUsers();
    const defaultRepSelect = document.getElementById('importDoctorsRepSelect');
    const defaultRepId = defaultRepSelect ? defaultRepSelect.value : '';

    pendingDoctorsImport = [];
    let validCount = 0;
    let invalidCount = 0;
    const tableRowsHtml = [];

    rows.forEach((r, idx) => {
      const name = String(r.doctorname || r.name || r.doctor || r['اسمالطبيب'] || r['الطبيب'] || '').trim();
      const specialty = String(r.specialty || r.speciality || r.spec || r['التخصص'] || 'Internal Medicine').trim();
      let docClass = String(r.class || r.classification || r['الفئة'] || 'A').trim().toUpperCase();
      if (!['A', 'B', 'C'].includes(docClass)) docClass = 'A';
      const address = String(r.address || r.clinicaddress || r['العنوان'] || '').trim();
      const phone = String(r.phone || r.mobile || r.telephone || r['الهاتف'] || '').trim();
      const rowAreaText = String(r.area || r.areaName || r.territory || r.brick || r['المنطقة'] || '').trim();

      const repKey = String(r.repcode || r.repid || r.rep || r.assignedrep || r['المندوب'] || '').trim();
      let matchedRep = null;
      if (repKey) {
        matchedRep = allUsers.find((u) => 
          String(u.id).toLowerCase() === repKey.toLowerCase() ||
          String(u.employeeCode || '').toLowerCase() === repKey.toLowerCase() ||
          String(u.code || '').toLowerCase() === repKey.toLowerCase() ||
          String(u.name || '').toLowerCase() === repKey.toLowerCase()
        );
      }
      if (!matchedRep && defaultRepId) {
        matchedRep = allUsers.find((u) => u.id === defaultRepId);
      }

      const isValid = Boolean(name && address);
      if (isValid) {
        validCount++;
        pendingDoctorsImport.push({
          rowNumber: idx + 1,
          name,
          specialty,
          class: docClass,
          address,
          phone,
          area: rowAreaText,
          repId: matchedRep ? matchedRep.id : (defaultRepId || null),
          repFromFile: Boolean(repKey && matchedRep)
        });
      } else {
        invalidCount++;
      }

      const statusBadge = isValid
        ? `<span class="badge badge-import-valid">Valid</span>`
        : `<span class="badge badge-import-invalid">Missing Data</span>`;

      const repName = matchedRep ? matchedRep.name : 'Unassigned';

      tableRowsHtml.push(`
        <tr>
          <td>${idx + 1}</td>
          <td>${statusBadge}</td>
          <td><strong>${window.escapeHtml(name || '-')}</strong></td>
          <td>${window.escapeHtml(specialty || '-')}</td>
          <td>${window.escapeHtml(docClass)}</td>
          <td>${window.escapeHtml(address || '-')}</td>
          <td>${window.escapeHtml(phone || '-')}</td>
          <td>${window.escapeHtml(repName)}</td>
        </tr>
      `);
    });

    const tableBody = document.getElementById('doctorsPreviewTableBody');
    if (tableBody) tableBody.innerHTML = tableRowsHtml.slice(0, 200).join('') + (tableRowsHtml.length > 200 ? `<tr><td colspan="8">Preview shows first 200 of ${tableRowsHtml.length} rows.</td></tr>` : '');

    const badgesContainer = document.getElementById('doctorsValidationBadges');
    if (badgesContainer) {
      badgesContainer.innerHTML = `
        <span class="badge badge-import-total">Total: ${rows.length}</span>
        <span class="badge badge-import-valid-pill">Valid: ${validCount}</span>
        ${invalidCount > 0 ? `<span class="badge badge-import-invalid-pill">Invalid: ${invalidCount}</span>` : ''}
      `;
    }

    const previewContainer = document.getElementById('doctorsPreviewContainer');
    if (previewContainer) previewContainer.style.display = 'block';

    const confirmBtn = document.getElementById('btnConfirmImportDoctors');
    if (confirmBtn) confirmBtn.disabled = (validCount === 0);
  };

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!['csv', 'xlsx', 'xls'].includes(ext)) {
    if (typeof showToast === 'function') showToast('Invalid file format. Only .csv, .xlsx, and .xls files are supported.', 'error');
    if (event && event.target) event.target.value = '';
    return;
  }
  if (ext === 'csv') {
    if (file.size > 10 * 1024 * 1024) {
      if (typeof showToast === 'function') showToast('Import file is too large (max 10 MB). Split it and retry.', 'error');
      if (event && event.target) event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onerror = function() {
      if (typeof showToast === 'function') showToast('Failed to read CSV file.', 'error');
      if (event && event.target) event.target.value = '';
    };
    reader.onload = function(e) {
      try {
        const text = e.target.result;
        const rows = parseCSV(text);
        if (rows.length > 20000) {
          if (typeof showToast === 'function') showToast(`Import file has too many rows (${rows.length}; max 20000). Split it and retry.`, 'error');
          return;
        }
        processRows(rows);
      } catch (err) {
        console.error('CSV parse error:', err);
        if (typeof showToast === 'function') showToast('Error parsing CSV file', 'error');
      } finally {
        if (event && event.target) event.target.value = '';
      }
    };
    reader.readAsText(file);
  } else {
    parseExcelFile(file, (rows) => {
      processRows(rows);
      if (event && event.target) event.target.value = '';
    }, () => {
      if (event && event.target) event.target.value = '';
    });
  }
}
window.handleDoctorsFileSelected = handleDoctorsFileSelected;

function resolveImportHierarchyBindings(repId, defaultArea, allUsers, allLines) {
  let dmId = null;
  let lmId = null;
  const repObj = repId ? allUsers.find((u) => u.id === repId) : null;
  const lineId = (defaultArea && defaultArea.lineId)
    || (repObj && (repObj.lineId || (Array.isArray(repObj.lineIds) && repObj.lineIds[0])))
    || null;

  if (repId) {
    const directMgrId = repObj ? (repObj.dmId || repObj.managerId) : null;
    if (directMgrId) {
      const directMgr = allUsers.find((u) => u.id === directMgrId);
      if (directMgr) {
        const mgrRole = window.normalizeRole ? window.normalizeRole(directMgr.role) : (directMgr.role || '').toLowerCase();
        if (mgrRole === 'district_manager' || mgrRole === 'dm') {
          dmId = directMgr.id;
          if (directMgr.managerId) {
            const lmObj = allUsers.find((u) => u.id === directMgr.managerId);
            if (lmObj) lmId = lmObj.id;
          }
        } else if (mgrRole === 'line_manager' || mgrRole === 'lm') {
          lmId = directMgr.id;
        }
      }
    }
  } else if (defaultArea) {
    const areaDmId = typeof window.getAreaManagerId === 'function'
      ? window.getAreaManagerId(defaultArea, allUsers)
      : (defaultArea.dmId || defaultArea.districtManagerId || null);
    if (areaDmId) {
      dmId = areaDmId;
      const dmObj = allUsers.find((u) => u.id === areaDmId);
      if (dmObj && dmObj.managerId) {
        const lmObj = allUsers.find((u) => u.id === dmObj.managerId);
        if (lmObj) lmId = lmObj.id;
      }
    } else if (defaultArea.lmId || defaultArea.managerId) {
      const lmCandidate = allUsers.find((u) => u.id === (defaultArea.lmId || defaultArea.managerId));
      if (lmCandidate) {
        const r = window.normalizeRole ? window.normalizeRole(lmCandidate.role) : (lmCandidate.role || '').toLowerCase();
        if (r === 'line_manager' || r === 'lm') lmId = lmCandidate.id;
      }
    }
  }

  if (!lmId && lineId) {
    const lineObj = allLines.find((l) => l.id === lineId);
    if (lineObj && lineObj.lineManagerId) lmId = lineObj.lineManagerId;
  }

  return { dmId, lmId, lineId };
}

/**
 * The existing doctor an imported row duplicates, or null.
 * A row with a rep or a phone is matched by that. A row with neither is matched by
 * name, and by name plus area when the row names an area, so two doctors who share a
 * name in two different areas stay two doctors instead of one being dropped.
 */
function doctorImportAreaMatches(record, rowAreaName, allAreas) {
  if (!rowAreaName) return true;
  const direct = String((record && record.area) || '').trim().toLowerCase();
  if (direct && direct === rowAreaName) return true;
  const areaObj = (record && record.areaId) ? (allAreas || []).find((a) => a.id === record.areaId) : null;
  if (areaObj) {
    const n = String(areaObj.name || '').trim().toLowerCase();
    const c = String(areaObj.code || '').trim().toLowerCase();
    if ((n && n === rowAreaName) || (c && c === rowAreaName)) return true;
  }
  return false;
}

function findDuplicateDoctor(item, existingDocs, rowAreaName, allAreas) {
  const normName = String((item && item.name) || '').trim().toLowerCase();
  const normPhone = String((item && item.phone) || '').trim();
  const repId = item && item.repId;
  const areaName = String(rowAreaName || '').trim().toLowerCase();
  return (existingDocs || []).find((d) => {
    if (String((d && d.name) || '').trim().toLowerCase() !== normName) return false;
    if (repId && d.repId === repId) return true;
    if (normPhone && String(d.phone || '').trim() === normPhone) return true;
    if (!repId && !normPhone) {
      if (!areaName) return true;
      return doctorImportAreaMatches(d, areaName, allAreas);
    }
    return false;
  }) || null;
}

/**
 * Why an imported row was treated as a duplicate, in the words the summary shows.
 */
function describeImportSkip(item, match, rowAreaName) {
  const normPhone = String((item && item.phone) || '').trim();
  if (item && item.repId && match && match.repId === item.repId) return 'Same name and rep';
  if (normPhone && match && String(match.phone || '').trim() === normPhone) return 'Same phone number';
  if (rowAreaName) return 'Same name in the same area';
  return 'Same name, and no rep, phone or area to tell them apart';
}

/**
 * The keys an imported pharmacy row is matched by, and the keys an existing pharmacy
 * record answers to. Name plus rep, then name plus address, then name plus area, and
 * name alone only when the row carries none of the three.
 */
function getPharmacyImportKeys(item) {
  const n = String((item && item.name) || '').trim().toLowerCase();
  if (!n) return [];
  const a = String((item && item.address) || '').trim().toLowerCase();
  const area = String((item && (item.area || item.areaName || item.brick)) || '').trim().toLowerCase();
  const keys = [];
  if (item && item.repId) keys.push(`rep:${n}::${item.repId}`);
  if (a) keys.push(`addr:${n}::${a}`);
  else if (area) keys.push(`area:${n}::${area}`);
  else keys.push(`name:${n}`);
  return keys;
}

function describePharmacySkip(item) {
  const a = String((item && item.address) || '').trim().toLowerCase();
  const area = String((item && (item.area || item.areaName || item.brick)) || '').trim().toLowerCase();
  if (item && item.repId) return 'Same name and rep';
  if (a) return 'Same name and address';
  if (area) return 'Same name and area';
  return 'Same name, and no rep, address or area to tell them apart';
}

/**
 * Shows what an import did in the modal that ran it: how many rows landed, and every
 * row that was skipped with its row number and name, so whoever uploaded the file can
 * see what did not come through instead of finding out later.
 */
function renderImportResult(resultId, previewContainerId, confirmBtnId, importedCount, skippedRows, entityLabel) {
  const preview = document.getElementById(previewContainerId);
  if (preview) preview.style.display = 'none';
  const confirmBtn = document.getElementById(confirmBtnId);
  if (confirmBtn) confirmBtn.disabled = true;
  const box = document.getElementById(resultId);
  if (!box) return;
  const skipped = Array.isArray(skippedRows) ? skippedRows : [];
  const total = importedCount + skipped.length;
  const headline = skipped.length
    ? `<strong>${importedCount}</strong> of <strong>${total}</strong> rows imported, <strong>${skipped.length}</strong> skipped.`
    : `<strong>${importedCount}</strong> ${window.escapeHtml(entityLabel)} imported. No rows were skipped.`;
  const tableHtml = skipped.length
    ? `<div class="import-result-table-wrapper" style="margin-top: 10px;">
        <table class="report-table" style="width: 100%; font-size: 0.82rem;">
          <thead>
            <tr><th>Row</th><th>Name</th><th>Why it was skipped</th></tr>
          </thead>
          <tbody>
            ${skipped.map((row) => `<tr>
              <td>${window.escapeHtml(row.row)}</td>
              <td>${window.escapeHtml(row.name || '-')}</td>
              <td>${window.escapeHtml(row.reason || 'Already in the directory')}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>`
    : '';
  box.innerHTML = `
    <div class="alert ${skipped.length ? 'alert-warning' : 'alert-success'}" style="margin-bottom: 12px;">
      <div style="font-weight: 700; margin-bottom: 6px;">Import finished</div>
      <div>${headline}</div>
      ${tableHtml}
    </div>`;
  box.style.display = 'block';
  if (typeof box.scrollIntoView === 'function') {
    try { box.scrollIntoView({ block: 'nearest' }); } catch (e) {}
  }
}

async function confirmImportDoctors() {
  const user = checkAuth();
  const isAdmin = window.isAdmin ? window.isAdmin(user) : ((user && user.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === 'function') showToast('Permission Denied: Admin only.', 'error');
    return;
  }

  if (!pendingDoctorsImport || !pendingDoctorsImport.length) {
    if (typeof showToast === 'function') showToast('No valid records to import.', 'warning');
    return;
  }

  const allSpecs = (window.store && window.store.specialties ? window.store.specialties.getAll() : (window.MASTER_DATA && window.MASTER_DATA.specialties)) || [];
  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas)) || [];
  const allUsers = getSharedReportUsers();
  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines)) || [];

  let importedCount = 0;
  const skippedRows = [];
  pendingDoctorsImport.forEach((item, index) => {
    const rawSpec = String(item.specialty || "").trim().toLowerCase();
    const foundSpec = allSpecs.find((s) => 
      (s.name && s.name.toLowerCase() === rawSpec) || 
      (s.id && s.id.toLowerCase() === rawSpec) || 
      (s.code && s.code.toLowerCase() === rawSpec) || 
      (Array.isArray(s.aliases) && s.aliases.some((a) => a.toLowerCase() === rawSpec))
    );
    const specialtyId = foundSpec ? foundSpec.id : 'spec_other';
    const specialty = foundSpec ? foundSpec.name : (item.specialty || 'Other');
    const specialtyAr = foundSpec ? (foundSpec.nameAr || foundSpec.name) : specialty;

    const existingDocs = (window.store && window.store.doctors ? window.store.doctors.getAll() : (window.MASTER_DATA && window.MASTER_DATA.doctors)) || [];
    const rowAreaName = String(item.area || item.areaName || item.brick || '').trim().toLowerCase();
    // A row with neither a rep nor a phone is matched by name, and by name plus area
    // when it names an area; without any fallback every re-import added the row again.
    const duplicateDoctor = findDuplicateDoctor(item, existingDocs, rowAreaName, allAreas);
    if (duplicateDoctor) {
      skippedRows.push({
        row: item.rowNumber || (index + 1),
        name: item.name || '',
        reason: describeImportSkip(item, duplicateDoctor, rowAreaName)
      });
      return;
    }

    const repAreas = item.repId ? allAreas.filter((a) => a.repId === item.repId) : [];
    // Use the area named on the row when it matches one of the rep's areas; only
    // fall back to the rep's area when it is unambiguous, never to "the first one".
    const rowArea = rowAreaName
      ? repAreas.find((a) => String(a.name || '').trim().toLowerCase() === rowAreaName || String(a.code || '').trim().toLowerCase() === rowAreaName)
      : null;
    const defaultArea = rowArea || (repAreas.length === 1 ? repAreas[0] : null);
    const { dmId, lmId, lineId } = resolveImportHierarchyBindings(item.repId, defaultArea, allUsers, allLines);

    const doctorObj = {
      id: typeof window.genId === 'function' ? window.genId('doc_') : ('doc_' + Date.now() + '_' + index + '_' + Math.random().toString(36).slice(2, 6)),
      name: item.name,
      specialtyId,
      specialty,
      specialtyAr,
      class: item.class || 'A',
      address: item.address,
      clinicAddress: item.address,
      phone: item.phone || '',
      repId: item.repId,
      dmId,
      lmId,
      areaId: defaultArea ? defaultArea.id : null,
      // The territory named on the row is a better answer than the address when no
      // area record matches it, and it is what the duplicate check compares.
      area: defaultArea ? defaultArea.name : (String(item.area || '').trim() || item.address || ''),
      lineId,
      visitsThisQuarter: 0
    };

    if (window.store && window.store.doctors && typeof window.store.doctors.save === 'function') {
      window.store.doctors.save(doctorObj);
    } else {
      if (!window.MASTER_DATA) window.MASTER_DATA = {};
      if (!Array.isArray(window.MASTER_DATA.doctors)) window.MASTER_DATA.doctors = [];
      window.MASTER_DATA.doctors.unshift(doctorObj);
    }
    importedCount++;
  });

  if (typeof window.saveDataToStorage === 'function') window.saveDataToStorage();
  if (typeof window.pushLocalToCloud === 'function') {
    try { await window.pushLocalToCloud(true); } catch (e) {}
  }
  if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
    document.dispatchEvent(new CustomEvent('pharma:store:changed', { detail: { entity: 'doctors', action: 'import' } }));
  }

  pendingDoctorsImport = [];
  renderImportResult('doctorsImportResult', 'doctorsPreviewContainer', 'btnConfirmImportDoctors', importedCount, skippedRows, 'doctors');

  if (typeof showToast === 'function') {
    if (window.__saveFailed || window.__masterPushDirty) {
      showToast((window.__saveFailed && window.__saveFailed.message) || `Imported ${importedCount} doctors locally only — server sync failed.`, 'error');
    } else if (skippedRows.length) {
      showToast(`Imported ${importedCount} doctors. ${skippedRows.length} row(s) skipped - see the summary.`, 'warning');
    } else {
      showToast(`Successfully imported ${importedCount} doctors!`, 'success');
    }
  }

  if (typeof renderDoctorsReport === 'function') {
    renderDoctorsReport();
  }
}
window.confirmImportDoctors = confirmImportDoctors;

function openImportPharmaciesModal() {
  const user = checkAuth();
  const isAdmin = window.isAdmin ? window.isAdmin(user) : ((user && user.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === 'function') {
      showToast('Permission Denied: Admin only.', 'error');
    }
    return;
  }
  const modal = document.getElementById('importPharmaciesModal');
  if (modal) modal.style.display = 'flex';

  pendingPharmaciesImport = [];
  const fileInput = document.getElementById('pharmaciesFileInput');
  if (fileInput) fileInput.value = '';
  const fileNameDisplay = document.getElementById('pharmaciesSelectedFileName');
  if (fileNameDisplay) {
    fileNameDisplay.style.display = 'none';
    fileNameDisplay.textContent = '';
  }
  const previewContainer = document.getElementById('pharmaciesPreviewContainer');
  if (previewContainer) previewContainer.style.display = 'none';
  const tableBody = document.getElementById('pharmaciesPreviewTableBody');
  if (tableBody) tableBody.innerHTML = '';
  const badges = document.getElementById('pharmaciesValidationBadges');
  if (badges) badges.innerHTML = '';
  const confirmBtn = document.getElementById('btnConfirmImportPharmacies');
  if (confirmBtn) confirmBtn.disabled = true;
  const resultBox = document.getElementById('pharmaciesImportResult');
  if (resultBox) {
    resultBox.style.display = 'none';
    resultBox.innerHTML = '';
  }

  populateModalHierarchy('importPharmaciesLmSelect', 'importPharmaciesDmSelect', 'importPharmaciesRepSelect');
}
window.openImportPharmaciesModal = openImportPharmaciesModal;

function closeImportPharmaciesModal() {
  const modal = document.getElementById('importPharmaciesModal');
  if (modal) modal.style.display = 'none';
  pendingPharmaciesImport = [];
}
window.closeImportPharmaciesModal = closeImportPharmaciesModal;

function onPharmaciesImportLmChange() {
  updateModalDMs('importPharmaciesLmSelect', 'importPharmaciesDmSelect', 'importPharmaciesRepSelect');
}
window.onPharmaciesImportLmChange = onPharmaciesImportLmChange;

function onPharmaciesImportDmChange() {
  updateModalReps('importPharmaciesDmSelect', 'importPharmaciesRepSelect');
}
window.onPharmaciesImportDmChange = onPharmaciesImportDmChange;

function onPharmaciesImportRepChange() {
  const sel = document.getElementById('importPharmaciesRepSelect');
  if (!sel || !Array.isArray(pendingPharmaciesImport)) return;
  pendingPharmaciesImport.forEach((r) => { if (!r.repFromFile) r.repId = sel.value || null; });
}
window.onPharmaciesImportRepChange = onPharmaciesImportRepChange;

function handlePharmaciesFileSelected(event) {
  const file = event && event.target && event.target.files && event.target.files[0];
  if (!file) return;

  const fileNameDisplay = document.getElementById('pharmaciesSelectedFileName');
  if (fileNameDisplay) {
    fileNameDisplay.style.display = 'block';
    fileNameDisplay.textContent = file.name;
  }

  

  const processRows = (rows) => {
    if (!rows || !rows.length) {
      if (typeof showToast === 'function') {
        showToast('Selected file is empty or incompatible.', 'warning');
      }
      return;
    }

    const allUsers = getSharedReportUsers();
    const defaultRepSelect = document.getElementById('importPharmaciesRepSelect');
    const defaultRepId = defaultRepSelect ? defaultRepSelect.value : '';

    pendingPharmaciesImport = [];
    let validCount = 0;
    let invalidCount = 0;
    const tableRowsHtml = [];

    rows.forEach((r, idx) => {
      const name = String(r.pharmacyname || r.name || r.pharmacy || r['اسمالصيدلية'] || r['الصيدلية'] || '').trim();
      const address = String(r.address || r['العنوان'] || '').trim();
      const contactPerson = String(r.contactperson || r.contact || r['المسؤول'] || '').trim();
      const phone = String(r.phone || r.mobile || r.telephone || r['الهاتف'] || '').trim();
      const rowAreaText = String(r.area || r.areaName || r.territory || r.brick || r['المنطقة'] || '').trim();

      const repKey = String(r.repcode || r.repid || r.rep || r.assignedrep || r['المندوب'] || '').trim();
      let matchedRep = null;
      if (repKey) {
        matchedRep = allUsers.find((u) => 
          String(u.id).toLowerCase() === repKey.toLowerCase() ||
          String(u.employeeCode || '').toLowerCase() === repKey.toLowerCase() ||
          String(u.code || '').toLowerCase() === repKey.toLowerCase() ||
          String(u.name || '').toLowerCase() === repKey.toLowerCase()
        );
      }
      if (!matchedRep && defaultRepId) {
        matchedRep = allUsers.find((u) => u.id === defaultRepId);
      }

      const isValid = Boolean(name && address);
      if (isValid) {
        validCount++;
        pendingPharmaciesImport.push({
          rowNumber: idx + 1,
          name,
          address,
          contactPerson,
          phone,
          area: rowAreaText,
          repId: matchedRep ? matchedRep.id : (defaultRepId || null),
          repFromFile: Boolean(repKey && matchedRep)
        });
      } else {
        invalidCount++;
      }

      const statusBadge = isValid
        ? `<span class="badge badge-import-valid">Valid</span>`
        : `<span class="badge badge-import-invalid">Missing Data</span>`;

      const repName = matchedRep ? matchedRep.name : 'Unassigned';

      tableRowsHtml.push(`
        <tr>
          <td>${idx + 1}</td>
          <td>${statusBadge}</td>
          <td><strong>${window.escapeHtml(name || '-')}</strong></td>
          <td>${window.escapeHtml(address || '-')}</td>
          <td>${window.escapeHtml(contactPerson || '-')}</td>
          <td>${window.escapeHtml(phone || '-')}</td>
          <td>${window.escapeHtml(repName)}</td>
        </tr>
      `);
    });

    const tableBody = document.getElementById('pharmaciesPreviewTableBody');
    if (tableBody) tableBody.innerHTML = tableRowsHtml.slice(0, 200).join('') + (tableRowsHtml.length > 200 ? `<tr><td colspan="8">Preview shows first 200 of ${tableRowsHtml.length} rows.</td></tr>` : '');

    const badgesContainer = document.getElementById('pharmaciesValidationBadges');
    if (badgesContainer) {
      badgesContainer.innerHTML = `
        <span class="badge badge-import-total">Total: ${rows.length}</span>
        <span class="badge badge-import-valid-pill">Valid: ${validCount}</span>
        ${invalidCount > 0 ? `<span class="badge badge-import-invalid-pill">Invalid: ${invalidCount}</span>` : ''}
      `;
    }

    const previewContainer = document.getElementById('pharmaciesPreviewContainer');
    if (previewContainer) previewContainer.style.display = 'block';

    const confirmBtn = document.getElementById('btnConfirmImportPharmacies');
    if (confirmBtn) confirmBtn.disabled = (validCount === 0);
  };

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!['csv', 'xlsx', 'xls'].includes(ext)) {
    if (typeof showToast === 'function') showToast('Invalid file format. Only .csv, .xlsx, and .xls files are supported.', 'error');
    if (event && event.target) event.target.value = '';
    return;
  }
  if (ext === 'csv') {
    if (file.size > 10 * 1024 * 1024) {
      if (typeof showToast === 'function') showToast('Import file is too large (max 10 MB). Split it and retry.', 'error');
      if (event && event.target) event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onerror = function() {
      if (typeof showToast === 'function') showToast('Failed to read CSV file.', 'error');
      if (event && event.target) event.target.value = '';
    };
    reader.onload = function(e) {
      try {
        const text = e.target.result;
        const rows = parseCSV(text);
        if (rows.length > 20000) {
          if (typeof showToast === 'function') showToast(`Import file has too many rows (${rows.length}; max 20000). Split it and retry.`, 'error');
          return;
        }
        processRows(rows);
      } catch (err) {
        console.error('CSV parse error:', err);
        if (typeof showToast === 'function') showToast('Error parsing CSV file', 'error');
      } finally {
        if (event && event.target) event.target.value = '';
      }
    };
    reader.readAsText(file);
  } else {
    parseExcelFile(file, (rows) => {
      processRows(rows);
      if (event && event.target) event.target.value = '';
    }, () => {
      if (event && event.target) event.target.value = '';
    });
  }
}
window.handlePharmaciesFileSelected = handlePharmaciesFileSelected;

async function confirmImportPharmacies() {
  const user = checkAuth();
  const isAdmin = window.isAdmin ? window.isAdmin(user) : ((user && user.role) === 'admin');
  if (!isAdmin) {
    if (typeof showToast === 'function') showToast('Permission Denied: Admin only.', 'error');
    return;
  }

  if (!pendingPharmaciesImport || !pendingPharmaciesImport.length) {
    if (typeof showToast === 'function') showToast('No valid records to import.', 'warning');
    return;
  }

  const allAreas = (window.store && window.store.areas ? window.store.areas.getAll() : (window.MASTER_DATA && window.MASTER_DATA.areas)) || [];
  const allUsers = getSharedReportUsers();
  const allLines = (window.store && window.store.productLines ? window.store.productLines.getAll() : (window.MASTER_DATA && window.MASTER_DATA.productLines)) || [];

  const existingPharms = (window.store && window.store.pharmacies ? window.store.pharmacies.getAll() : (window.MASTER_DATA && window.MASTER_DATA.pharmacies)) || [];
  const seenPharmKeys = new Set();
  existingPharms.forEach((p) => {
    if (!String(p.name || '').trim()) return;
    getPharmacyImportKeys(p).forEach((k) => seenPharmKeys.add(k));
  });
  let importedCount = 0;
  const skippedRows = [];
  pendingPharmaciesImport.forEach((item, index) => {
    const rowAreaName = String(item.area || item.areaName || item.brick || '').trim().toLowerCase();
    const itemKeys = getPharmacyImportKeys(item);
    if (itemKeys.some((k) => seenPharmKeys.has(k))) {
      skippedRows.push({
        row: item.rowNumber || (index + 1),
        name: item.name || '',
        reason: describePharmacySkip(item)
      });
      return;
    }
    itemKeys.forEach((k) => seenPharmKeys.add(k));
    importedCount++;
    const repAreas = item.repId ? allAreas.filter((a) => a.repId === item.repId) : [];
    // Same rule as the doctor import: the row's own area when it names one of the
    // rep's areas, then the rep's area only when there is just one to choose from.
    const rowArea = rowAreaName
      ? repAreas.find((a) => String(a.name || '').trim().toLowerCase() === rowAreaName || String(a.code || '').trim().toLowerCase() === rowAreaName)
      : null;
    const defaultArea = rowArea || (repAreas.length === 1 ? repAreas[0] : null);
    const { dmId, lmId, lineId } = resolveImportHierarchyBindings(item.repId, defaultArea, allUsers, allLines);

    const pharmacyObj = {
      id: typeof window.genId === 'function' ? window.genId('pharm_') : ('pharm_' + Date.now() + '_' + index + '_' + Math.random().toString(36).slice(2, 6)),
      name: item.name,
      address: item.address,
      contactPerson: item.contactPerson || '',
      phone: item.phone || '',
      repId: item.repId,
      dmId,
      lmId,
      areaId: defaultArea ? defaultArea.id : null,
      area: defaultArea ? defaultArea.name : (String(item.area || '').trim() || item.address || ''),
      lineId
    };

    if (window.store && window.store.pharmacies && typeof window.store.pharmacies.save === 'function') {
      window.store.pharmacies.save(pharmacyObj);
    } else {
      if (!window.MASTER_DATA) window.MASTER_DATA = {};
      if (!Array.isArray(window.MASTER_DATA.pharmacies)) window.MASTER_DATA.pharmacies = [];
      window.MASTER_DATA.pharmacies.unshift(pharmacyObj);
    }
  });

  if (typeof window.saveDataToStorage === 'function') window.saveDataToStorage();
  if (typeof window.pushLocalToCloud === 'function') {
    try { await window.pushLocalToCloud(true); } catch (e) {}
  }
  if (typeof document !== 'undefined' && typeof CustomEvent === 'function') {
    document.dispatchEvent(new CustomEvent('pharma:store:changed', { detail: { entity: 'pharmacies', action: 'import' } }));
  }

  pendingPharmaciesImport = [];
  renderImportResult('pharmaciesImportResult', 'pharmaciesPreviewContainer', 'btnConfirmImportPharmacies', importedCount, skippedRows, 'pharmacies');

  if (typeof showToast === 'function') {
    if (window.__saveFailed || window.__masterPushDirty) {
      showToast((window.__saveFailed && window.__saveFailed.message) || `Imported ${importedCount} pharmacies locally only — server sync failed.`, 'error');
    } else if (skippedRows.length) {
      showToast(`Imported ${importedCount} pharmacies. ${skippedRows.length} row(s) skipped - see the summary.`, 'warning');
    } else {
      showToast(`Successfully imported ${importedCount} pharmacies!`, 'success');
    }
  }

  if (typeof renderPharmaciesReport === 'function') {
    renderPharmaciesReport();
  }
}
window.confirmImportPharmacies = confirmImportPharmacies;

/**
 * Parse an Excel file (.xlsx, .xls) using SheetJS into normalized objects
 */
const IMPORT_MAX_FILE_BYTES = 10 * 1024 * 1024;
const IMPORT_MAX_ROWS = 20000;

function parseExcelFile(file, callback, onDone) {
  if (file && file.size > IMPORT_MAX_FILE_BYTES) {
    const msg = 'Import file is too large (max 10 MB). Split it and retry.';
    if (typeof showToast === 'function') showToast(msg, 'error');
    if (typeof onDone === 'function') onDone();
    return;
  }
  const reader = new FileReader();
  reader.onerror = function () {
    const errMsg = 'Failed to read Excel file.';
    if (typeof showToast === 'function') showToast(errMsg, 'error');
    else if (typeof window.showToast === 'function') window.showToast(errMsg, 'error');
    if (typeof onDone === 'function') onDone();
  };
  reader.onload = async function (e) {
    try {
      if (typeof XLSX === 'undefined' && typeof window.ensureXlsxLoaded === 'function') {
        await window.ensureXlsxLoaded();
      }
      const data = new Uint8Array(e.target.result);
      if (typeof XLSX === 'undefined') {
        const msg = 'SheetJS library not loaded. Please ensure you are connected to the internet.';
        if (typeof showToast === 'function') showToast(msg, 'error');
        else if (typeof window.showToast === 'function') window.showToast(msg, 'error');
        return;
      }
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const matrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, blankrows: true, defval: '' });
      const headerKeywords = ['name', 'doctor', 'pharmacy', 'specialty', 'class', 'address', 'phone', 'contact', 'rep', 'code', 'الاسم', 'الدكتور', 'الصيدلية', 'التخصص', 'العنوان', 'الهاتف'];
      let headerRowIdx = 0;
      let bestScore = -1;
      const limit = Math.min(15, matrix.length);
      for (let i = 0; i < limit; i++) {
        const r = matrix[i];
        if (!Array.isArray(r)) continue;
        const filled = r.filter((c) => c !== null && c !== undefined && String(c).trim() !== '');
        let kwHits = 0;
        filled.forEach((c) => {
          const lc = String(c).trim().toLowerCase();
          if (headerKeywords.some((kw) => lc.includes(kw))) kwHits++;
        });
        const score = kwHits * 100 + filled.length;
        if (score > bestScore) {
          bestScore = score;
          headerRowIdx = i;
        }
      }
      const refStartRow = worksheet['!ref'] ? XLSX.utils.decode_range(worksheet['!ref']).s.r : 0;
      const rawJson = XLSX.utils.sheet_to_json(worksheet, { range: refStartRow + headerRowIdx, defval: '' });
      if (rawJson.length > IMPORT_MAX_ROWS) {
        const msg = `Import file has too many rows (${rawJson.length}; max ${IMPORT_MAX_ROWS}). Split it and retry.`;
        if (typeof showToast === 'function') showToast(msg, 'error');
        return;
      }
      // Normalize object keys to lowercase alphanumeric (same as parseCSV)
      const normalizedRows = rawJson.map((row) => {
        const cleanObj = {};
        Object.keys(row).forEach((k) => {
          const cleanKey = k.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]/g, '');
          cleanObj[cleanKey] = String(row[k] || '').trim();
        });
        return cleanObj;
      });
      callback(normalizedRows);
    } catch (err) {
      console.error('Error parsing Excel file:', err);
      const errMsg = 'Error parsing Excel file. Please make sure the file is a valid spreadsheet.';
      if (typeof showToast === 'function') showToast(errMsg, 'error');
      else if (typeof window.showToast === 'function') window.showToast(errMsg, 'error');
    } finally {
      if (typeof onDone === 'function') onDone();
    }
  };
  reader.readAsArrayBuffer(file);
}

/**
 * Generic Excel (.xlsx) or UTF-8 CSV exporter with BOM (Delegated to js/export-service.js)
 */
function downloadExcelOrCsv(filename, sheetName, dataRows, headers) {
  if (window.ExportService && typeof window.ExportService.downloadExcelOrCsv === "function") {
    return window.ExportService.downloadExcelOrCsv(filename, sheetName, dataRows, headers);
  }
}
window.downloadExcelOrCsv = downloadExcelOrCsv;
