/**
 * @file core-persistence.js
 * @description Local persistence: load/save MASTER_DATA, IndexedDB helper, cross-tab sync.
 * Extracted verbatim from app.js; loaded before app.js on every page that loads app.js.
 */

// Section 2: Local Persistence Handling
// ============================================================================
function loadDataFromStorage() {
  try {
    const cached = localStorage.getItem("pharma_master_data");
    if (cached) {
      const data = JSON.parse(cached);
      if (data) {
        if (Array.isArray(data.users)) {
          // Preserve existing Arabic nameAr; only default to English name if missing
          data.users.forEach((u) => {
            if (u && u.name && !u.nameAr) {
              u.nameAr = u.name;
            }
          });
          // Auto-migrate legacy medical rep EMP- codes to REP-
          data.users.forEach((u) => {
            if (u.role === "medical_rep" || u.role === "rep") {
              if (u.employeeCode && u.employeeCode.startsWith("EMP-")) {
                u.employeeCode = u.employeeCode.replace(/^EMP-/, "REP-");
              }
              if (u.code && u.code.startsWith("EMP-")) {
                u.code = u.code.replace(/^EMP-/, "REP-");
              }
            }
          });

          // Strictly deduplicate users by ID and email without mutating original display order
          const uniqueUsers = [];
          const seenIds = new Set();
          const seenEmails = new Set();

          data.users.forEach((u) => {
            if (!u) return;
            if (!u.id || typeof u.id !== "string" || !u.id.trim()) {
              u.id = genId("u");
            }
            const idKey = String(u.id);
            const emailKey = (u.email || "").toLowerCase().trim();

            if (seenIds.has(idKey)) return;
            if (emailKey && seenEmails.has(emailKey)) return;

            seenIds.add(idKey);
            if (emailKey) seenEmails.add(emailKey);
            uniqueUsers.push(u);
          });

          data.users = uniqueUsers;

          if ((typeof window !== "undefined" && window.DEMO_MODE === true) || data.users.length === 0) {
            DEFAULT_MASTER_DATA.users.forEach((u) => {
              const emailKey = (u.email || "").toLowerCase().trim();
              if (!data.users.some((existing) => existing.id === u.id || (emailKey && (existing.email || "").toLowerCase().trim() === emailKey))) {
                data.users.push(u);
              }
            });
          }

          // Self-healing: Repair missing managerId and hierarchy for existing stored users from default seed
          data.users.forEach((u) => {
            const def = DEFAULT_MASTER_DATA.users.find((du) => du.id === u.id || ((u.email || "").toLowerCase() === (du.email || "").toLowerCase()));
            if (def) {
              if (u.managerId === undefined || u.managerId === null) {
                u.managerId = def.managerId !== undefined ? def.managerId : null;
              }
              if (!u.lineId && def.lineId) {
                u.lineId = def.lineId;
              }
              if ((!u.lineIds || !u.lineIds.length) && Array.isArray(def.lineIds)) {
                u.lineIds = def.lineIds;
              }
              if (!u.hireDate && def.hireDate) {
                u.hireDate = def.hireDate;
              }
            } else if (!u.hireDate) {
              u.hireDate = "2024-01-15";
            }
          });
        }
        if (Array.isArray(data.notifications)) {
          data.notifications.forEach((n) => {
            if (n.titleEn) n.title = n.titleEn;
            if (n.messageEn) n.message = n.messageEn;
          });
        }
        if (data.currentUser) {
          const defCurrent = DEFAULT_MASTER_DATA.users.find((du) => du.id === data.currentUser.id || ((data.currentUser.email || "").toLowerCase() === (du.email || "").toLowerCase()));
          if (defCurrent && (data.currentUser.managerId === undefined || data.currentUser.managerId === null)) {
            data.currentUser.managerId = defCurrent.managerId !== undefined ? defCurrent.managerId : null;
          }
          if (!data.currentUser.hireDate) {
            data.currentUser.hireDate = defCurrent?.hireDate || "2024-01-15";
          }
        }
        if (!Array.isArray(data.distributors) || data.distributors.length === 0) {
          data.distributors = JSON.parse(JSON.stringify(DEFAULT_MASTER_DATA.distributors));
        } else {
          DEFAULT_MASTER_DATA.distributors.forEach((d) => {
            if (!data.distributors.some((existing) => existing.id === d.id)) {
              data.distributors.push(d);
            }
          });
        }
        if (!Array.isArray(data.specialties) || data.specialties.length < DEFAULT_MASTER_DATA.specialties.length || data.specialties.some((s) => s.id === "spec_internal" && s.name === "Internal Medicine")) {
          data.specialties = JSON.parse(JSON.stringify(DEFAULT_MASTER_DATA.specialties));
        }
        if (Array.isArray(data.doctors)) {
          data.doctors.forEach((d) => {
            if (!d) return;
            if (d.specialty === "Internal Medicine") { d.specialty = "IM"; d.specialtyId = "spec_im"; }
            else if (d.specialty === "Cardiology") { d.specialty = "CARD"; d.specialtyId = "spec_card"; }
            else if (d.specialty === "Orthopedics") { d.specialty = "ORTH"; d.specialtyId = "spec_orth"; }
            else if (d.specialty === "Pediatrics") { d.specialty = "PED"; d.specialtyId = "spec_ped"; }
            else if (d.specialty === "Dermatology") { d.specialty = "DERMA"; d.specialtyId = "spec_derma"; }
            else if (d.specialty === "Ophthalmology") { d.specialty = "OPHTH"; d.specialtyId = "spec_ophth"; }
            else if (d.specialty === "Neurology") { d.specialty = "NEURO"; d.specialtyId = "spec_neuro"; }
            else if (d.specialty === "Urology") { d.specialty = "URO"; d.specialtyId = "spec_uro"; }
            else if (d.specialty === "Gynecology") { d.specialty = "GYN"; d.specialtyId = "spec_gyn"; }
          });
        }
        if (Array.isArray(data.areas)) {
          data.areas.forEach((a) => {
            if (!a.lineId) a.lineId = "";
          });
          DEFAULT_MASTER_DATA.areas.forEach((da) => {
            if (!data.areas.some((existing) => existing.id === da.id)) {
              data.areas.push(da);
            }
          });
        } else {
          data.areas = JSON.parse(JSON.stringify(DEFAULT_MASTER_DATA.areas));
        }
        if (Array.isArray(data.productLines)) {
          data.productLines.forEach((pl) => {
            if (!pl.callFrequency) {
              pl.callFrequency = { classA: 4, classB: 3, classC: 1 };
            }
            if (Array.isArray(pl.products)) {
              pl.products.forEach((p) => {
                if (p.dosage && p.name && !p.name.toLowerCase().includes(p.dosage.toLowerCase())) {
                  p.name = `${p.name} ${p.dosage}`.trim();
                }
              });
            }
          });
        } else {
          data.productLines = JSON.parse(JSON.stringify(DEFAULT_MASTER_DATA.productLines));
        }
        // NEVER purge legitimate system-generated entities (doc_*, pharm_*, hosp_*, visit_*, leave_*, etc.)!
        if (!Array.isArray(data.doctors)) data.doctors = [];
        data.doctors = data.doctors.filter((d) => d && d.id && !/^d\d{1,4}$/.test(d.id));

        if (!Array.isArray(data.pharmacies)) data.pharmacies = [];
        const demoPharmacyIds = ["ph_1790626000001", "ph_1790626000002", "ph_1790626000003", "ph_1790626000004", "ph_1790626000005", "ph_1790626000006", "ph_1790626000007"];
        data.pharmacies = data.pharmacies.filter((p) => p && p.id && !/^ph\d{1,4}$/.test(p.id) && !/^p\d{1,4}$/.test(p.id) && !demoPharmacyIds.includes(p.id));

        if (!Array.isArray(data.hospitals)) data.hospitals = [];
        data.hospitals = data.hospitals.filter((h) => h && h.id && !/^h\d{1,4}$/.test(h.id));

        if (!Array.isArray(data.visits)) data.visits = [];
        data.visits = data.visits.filter((v) => v && v.id && !/^v\d{1,4}$/.test(v.id) && !/^today_v\d+$/.test(v.id));

        if (!Array.isArray(data.sales)) data.sales = [];
        data.sales = data.sales.filter((s) => s && s.id && !/^s\d{1,4}$/.test(s.id) && !/^ds_s\d+$/.test(s.id));

        if (!Array.isArray(data.leaves)) data.leaves = [];
        data.leaves = data.leaves.filter((l) => l && l.id && !/^l\d{1,4}$/.test(l.id));

        if (!Array.isArray(data.expenses)) {
          try {
            const rawExp = typeof localStorage !== "undefined" ? localStorage.getItem("pharma_expenses_data") : null;
            const parsedExp = rawExp ? JSON.parse(rawExp) : [];
            data.expenses = Array.isArray(parsedExp) ? parsedExp : [];
          } catch (_) {
            data.expenses = [];
          }
        }
        if (!Array.isArray(data.services)) {
          try {
            const rawSrv = typeof localStorage !== "undefined" ? localStorage.getItem("pharma_services_data") : null;
            const parsedSrv = rawSrv ? JSON.parse(rawSrv) : [];
            data.services = Array.isArray(parsedSrv) ? parsedSrv : [];
          } catch (_) {
            data.services = [];
          }
        }

        if (!Array.isArray(data.quizzes)) data.quizzes = [];
        data.quizzes = data.quizzes.filter((q) => q && q.id && !/^q\d{1,4}$/.test(q.id) && q.id !== "quiz_101" && q.id !== "quiz_102");

        if (!Array.isArray(data.pharmacyOverrides)) data.pharmacyOverrides = [];
        if (!Array.isArray(data.notifications)) data.notifications = [];
        const legacyDemoNotifIds = ["notif_rep_1", "notif_rep_2", "notif_rep_3", "notif_dm_1", "notif_dm_2", "notif_hr_1"];
        data.notifications = data.notifications.filter((n) => n && n.userId && !legacyDemoNotifIds.includes(n.id));

        if (!Array.isArray(data.users)) data.users = [];
        if ((typeof window !== "undefined" && window.DEMO_MODE === true) || data.users.length === 0) {
          DEFAULT_MASTER_DATA.users.forEach((defUser) => {
            const emailKey = (defUser.email || "").toLowerCase().trim();
            if (!data.users.some((u) => u.id === defUser.id || (emailKey && (u.email || "").toLowerCase().trim() === emailKey))) {
              data.users.push(defUser);
            }
          });
        }
        // Auto-migration: If pharma_master_data still contains distributorSales, extract it to pharma_sales_data
        if ("distributorSales" in data) {
          if (Array.isArray(data.distributorSales) && data.distributorSales.length > 0) {
            try {
              if (!localStorage.getItem("pharma_sales_data")) {
                localStorage.setItem("pharma_sales_data", JSON.stringify(data.distributorSales));
              }
            } catch (e) {
              console.error("Error migrating distributorSales to pharma_sales_data:", e);
            }
          }
          delete data.distributorSales;
          try {
            localStorage.setItem("pharma_master_data", JSON.stringify(data));
          } catch (e) {}
        }
      }

      // Load distributorSales from dedicated pharma_sales_data storage
      let salesData = [];
      try {
        const cachedSales = localStorage.getItem("pharma_sales_data");
        if (cachedSales) {
          salesData = JSON.parse(cachedSales);
        }
      } catch (err) {
        console.error("Error loading pharma_sales_data from localStorage:", err);
      }
      if (Array.isArray(salesData)) {
        salesData = salesData.filter((s) => s && s.id && !s.id.startsWith("ds_s"));
      }
      data.distributorSales = Array.isArray(salesData) ? salesData : [];

      if (Array.isArray(data.targets)) {
        data.targets = data.targets.filter((t) => t && t.id && !t.id.startsWith("target_s"));
      }

      // One-time auto-migration for legacy IDs in cached localStorage (bypasses overhead on subsequent page loads)
      const isAlreadyMigrated = typeof localStorage !== "undefined" && localStorage.getItem("pharma_legacy_migrated_v2") === "true";
      if (!isAlreadyMigrated) {
        const legacyIdMap = {
        rep1: "u1790626000001", rep2: "u1790626000002", rep3: "u1790626000003", rep4: "u1790626000004", rep5: "u1790626000005",
        admin1: "u1790626000010", bu1: "u1790626000011", lm1: "u1790626000012", lm2: "u1790626000013",
        dm1: "u1790626000014", dm2: "u1790626000015", dm3: "u1790626000016", hr1: "u1790626000017",
        pm1: "u1790626000018", pm2: "u1790626000019"
      };
      const legacyLineMap = { line1: "", line2: "", line3: "line_1790626000003", line_1790626036368: "" };
      const legacyAreaMap = { area1: "area_1790626000001", area2: "area_1790626000002", area3: "area_1790626000003", area4: "area_1790626000004" };
      const legacyProdMap = {};
      const legacyPharmMap = { p1: "ph_1790626000001", p2: "ph_1790626000002", p3: "ph_1790626000003", p4: "ph_1790626000004", p5: "ph_1790626000005", p6: "ph_1790626000006", p7: "ph_1790626000007" };
      const legacyDistMap = { dist1: "dist_1790626000001", dist2: "dist_1790626000002", dist3: "dist_1790626000003" };
      const legacyAnnMap = { ann1: "ann_1790626000001", ann2: "ann_1790626000002", ann3: "ann_1790626000003", ann4: "ann_1790626000004", ann5: "ann_1790626000005", ann6: "ann_1790626000006", ann7: "ann_1790626000007", ann8: "ann_1790626000008" };
      const legacyNotifMap = { notif_rep_1: "notif_1790626000001", notif_rep_2: "notif_1790626000002", notif_rep_3: "notif_1790626000003", notif_dm_1: "notif_1790626000004", notif_dm_2: "notif_1790626000005", notif_hr_1: "notif_1790626000006" };

      const legacyOldHashes = [
        "240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9",
        "d041f6dd2d671f68144bd4d667f96a6146dbf2ed0f71f19b532ce1e2826f8f92",
        "89f47494d297f9d32d560ed935ab7628ce85107354c58f48fe3208edd663cb3b",
        "d174dafe4358df15f9e096a2f0c930ae700e37f145e17211f876a0b303c32869",
        "9c410f599d2b705887a40ba8d3b769dda7721929e5a9ef6999c409bc6125fda2",
        "ae087349bb953601482c9c52169257c0cb0371cbac3d921b5896a9aba8cc8a43",
        "8d969eef6ecad3c29a3a629280e686cf0c3f5d5a86aff3ca12020c923adc6c92",
        "070a3b5e8d4bd5c46acccb91c9c54614c0cd649e78c4c4719e3a64270bae5ddf"
      ];
      if (Array.isArray(data.users)) {
        let legacyHashSkippedCount = 0;
        data.users.forEach((u) => {
          if (legacyIdMap[u.id]) u.id = legacyIdMap[u.id];
          if (u.passwordHash && legacyOldHashes.includes(u.passwordHash)) {
            if (typeof window !== "undefined" && window.DEMO_MODE === true) {
              u.passwordHash = "9e3fb73091725b6689773b1bda8abe9e3db91c52a8c343fa074aaf8990e44f0f";
              u.mustChangePassword = true;
            } else {
              legacyHashSkippedCount++;
            }
          }
          if (legacyIdMap[u.managerId]) u.managerId = legacyIdMap[u.managerId];
          if (legacyLineMap[u.lineId]) u.lineId = legacyLineMap[u.lineId];
          if (Array.isArray(u.lineIds)) u.lineIds = u.lineIds.map((l) => legacyLineMap[l] || l);
          if (legacyAreaMap[u.areaId]) u.areaId = legacyAreaMap[u.areaId];
          if (Array.isArray(u.areaIds)) u.areaIds = u.areaIds.map((a) => legacyAreaMap[a] || a);
          if (Array.isArray(u.productIds)) u.productIds = u.productIds.map((p) => legacyProdMap[p] || p);
        });
        if (legacyHashSkippedCount > 0) {
          console.warn("[Security] Skipped legacy password hash migration for " + legacyHashSkippedCount + " account(s) (DEMO_MODE is false).");
        }
      }
      if (Array.isArray(data.areas)) {
        data.areas.forEach((a) => {
          if (legacyAreaMap[a.id]) a.id = legacyAreaMap[a.id];
          if (legacyLineMap[a.lineId]) a.lineId = legacyLineMap[a.lineId];
          if (legacyIdMap[a.repId]) a.repId = legacyIdMap[a.repId];
          if (Array.isArray(a.aliases)) {
            a.aliases.forEach((al) => {
              if (legacyDistMap[al.distributorId]) al.distributorId = legacyDistMap[al.distributorId];
            });
          }
        });
      }
      if (Array.isArray(data.productLines)) {
        data.productLines.forEach((l) => {
          if (legacyLineMap[l.id]) l.id = legacyLineMap[l.id];
          if (legacyIdMap[l.lineManagerId]) l.lineManagerId = legacyIdMap[l.lineManagerId];
          if (Array.isArray(l.products)) {
            l.products.forEach((p) => {
              if (legacyProdMap[p.id]) p.id = legacyProdMap[p.id];
              if (p.dosage && p.name && !p.name.toLowerCase().includes(p.dosage.toLowerCase())) {
                p.name = `${p.name} ${p.dosage}`.trim();
              }
              if (Array.isArray(p.aliases)) {
                p.aliases.forEach((al) => {
                  if (legacyDistMap[al.distributorId]) al.distributorId = legacyDistMap[al.distributorId];
                });
              }
            });
          }
        });
      }
      if (Array.isArray(data.pharmacies)) {
        data.pharmacies.forEach((ph) => {
          if (legacyPharmMap[ph.id]) ph.id = legacyPharmMap[ph.id];
          if (legacyAreaMap[ph.areaId]) ph.areaId = legacyAreaMap[ph.areaId];
          if (legacyLineMap[ph.lineId]) ph.lineId = legacyLineMap[ph.lineId];
          if (legacyIdMap[ph.repId]) ph.repId = legacyIdMap[ph.repId];
        });
      }
      if (Array.isArray(data.distributors)) {
        data.distributors.forEach((d) => {
          if (legacyDistMap[d.id]) d.id = legacyDistMap[d.id];
        });
      }
      if (Array.isArray(data.importBatches)) {
        data.importBatches.forEach((b) => {
          if (legacyDistMap[b.distributorId]) b.distributorId = legacyDistMap[b.distributorId];
        });
      }
      if (Array.isArray(data.pharmacyOverrides)) {
        data.pharmacyOverrides.forEach((po) => {
          if (legacyDistMap[po.distributorId]) po.distributorId = legacyDistMap[po.distributorId];
          if (legacyAreaMap[po.areaId]) po.areaId = legacyAreaMap[po.areaId];
          if (legacyPharmMap[po.pharmacyId]) po.pharmacyId = legacyPharmMap[po.pharmacyId];
        });
      }
      if (Array.isArray(data.announcements)) {
        data.announcements.forEach((an) => {
          if (legacyAnnMap[an.id]) an.id = legacyAnnMap[an.id];
        });
      }
      if (Array.isArray(data.notifications)) {
        data.notifications.forEach((n) => {
          if (legacyNotifMap[n.id]) n.id = legacyNotifMap[n.id];
          if (legacyIdMap[n.userId]) n.userId = legacyIdMap[n.userId];
        });
      }
      if (Array.isArray(data.visits)) {
        data.visits.forEach((v) => {
          if (legacyIdMap[v.repId]) v.repId = legacyIdMap[v.repId];
          if (legacyLineMap[v.lineId]) v.lineId = legacyLineMap[v.lineId];
          if (legacyAreaMap[v.areaId]) v.areaId = legacyAreaMap[v.areaId];
        });
      }
      if (Array.isArray(data.targets)) {
        data.targets.forEach((t) => {
          if (legacyIdMap[t.repId]) t.repId = legacyIdMap[t.repId];
          if (legacyProdMap[t.productId]) t.productId = legacyProdMap[t.productId];
          if (legacyAreaMap[t.areaId]) t.areaId = legacyAreaMap[t.areaId];
          if (!t.areaId && t.repId && Array.isArray(data.areas)) {
            const matchedArea = data.areas.find((a) => a.repId === t.repId);
            if (matchedArea) t.areaId = matchedArea.id;
          }
        });
      }
      if (Array.isArray(data.distributorSales)) {
        let salesMigrated = false;
        data.distributorSales.forEach((s) => {
          if (s.distributorId && legacyDistMap[s.distributorId]) {
            s.distributorId = legacyDistMap[s.distributorId];
            salesMigrated = true;
          }
          if (s.productId && legacyProdMap[s.productId]) {
            s.productId = legacyProdMap[s.productId];
            salesMigrated = true;
          }
          if (s.pharmacyId && legacyPharmMap[s.pharmacyId]) {
            s.pharmacyId = legacyPharmMap[s.pharmacyId];
            salesMigrated = true;
          }
          if (s.lineId && legacyLineMap[s.lineId]) {
            s.lineId = legacyLineMap[s.lineId];
            salesMigrated = true;
          }
          if (s.areaId && legacyAreaMap[s.areaId]) {
            s.areaId = legacyAreaMap[s.areaId];
            salesMigrated = true;
          }
          if (s.repId && legacyIdMap[s.repId]) {
            s.repId = legacyIdMap[s.repId];
            salesMigrated = true;
          }
        });
        if (salesMigrated) {
          try {
            localStorage.setItem("pharma_sales_data", JSON.stringify(data.distributorSales));
          } catch (e) {}
        }
      }

      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("pharma_legacy_migrated_v2", "true");
        }
      } catch (e) {}
    }

      return data;
    }
  } catch (err) {
    console.error("Error loading pharma_master_data from localStorage:", err);
  }

  const defaultData = JSON.parse(JSON.stringify(DEFAULT_MASTER_DATA));
  let fallbackSales = [];
  try {
    const cachedSales = localStorage.getItem("pharma_sales_data");
    if (cachedSales) {
      fallbackSales = JSON.parse(cachedSales);
      if (Array.isArray(fallbackSales)) {
        let changed = false;
        const legacyDistMap = { dist1: "dist_1790626000001", dist2: "dist_1790626000002", dist3: "dist_1790626000003" };
        fallbackSales.forEach((s) => {
          if (s && s.distributorId && legacyDistMap[s.distributorId]) {
            s.distributorId = legacyDistMap[s.distributorId];
            changed = true;
          }
        });
        if (changed) {
          try {
            localStorage.setItem("pharma_sales_data", JSON.stringify(fallbackSales));
          } catch (e) {}
        }
      }
    }
  } catch (e) {}
  defaultData.distributorSales = Array.isArray(fallbackSales) ? fallbackSales : [];
  return defaultData;
}

const MAX_MASTER_PAYLOAD_BYTES = Math.floor(3.5 * 1024 * 1024);

function assertPayloadBudget(obj, maxBytes = MAX_MASTER_PAYLOAD_BYTES) {
  const serialized = typeof obj === "string" ? obj : JSON.stringify(obj);
  const size = serialized.length;
  if (size > maxBytes) {
    const err = new Error(`Master payload size (${size} bytes) exceeds 3.5 MB limit (${maxBytes} bytes).`);
    err.sizeBytes = size;
    err.maxBytes = maxBytes;
    throw err;
  }
  return serialized;
}

function clearSaveFailureBanner() {
  if (typeof document === "undefined") return;
  const el = document.getElementById("pharmaSaveFailureBanner");
  if (el && el.parentNode) el.parentNode.removeChild(el);
}

function showSaveFailureBanner(message) {
  if (typeof document === "undefined" || !document.body) return;
  const mainCopy = "Your last change was not saved. Do not close this tab.";
  const retryCopy = "Retry";
  let banner = document.getElementById("pharmaSaveFailureBanner");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "pharmaSaveFailureBanner";
    banner.setAttribute("role", "alert");
    banner.style.cssText =
      "position:fixed;bottom:0;left:0;right:0;z-index:2147483647;background:#991b1b;color:#fff;padding:10px 16px;display:flex;align-items:center;justify-content:center;gap:12px;font-size:13px;font-weight:600;box-shadow:0 -2px 10px rgba(0,0,0,0.25);";
    document.body.appendChild(banner);
  }
  banner.innerHTML = "";
  const textSpan = document.createElement("span");
  textSpan.textContent = message ? `${mainCopy} (${message})` : mainCopy;
  const retryBtn = document.createElement("button");
  retryBtn.type = "button";
  retryBtn.textContent = retryCopy;
  retryBtn.style.cssText =
    "background:#fff;color:#991b1b;border:none;border-radius:4px;padding:4px 12px;font-weight:700;cursor:pointer;";
  retryBtn.onclick = function () {
    if (window.__masterPushDirty && typeof window.pushLocalToCloud === "function") {
      window.pushLocalToCloud(true);
      return;
    }
    try {
      saveDataToStorage();
    } catch (_) {}
  };
  banner.appendChild(textSpan);
  banner.appendChild(retryBtn);
}

function markMasterDirty() {
  try {
    const uid = (window.currentUser && window.currentUser.id) || localStorage.getItem("userId") || "";
    localStorage.setItem("pharma_master_dirty", JSON.stringify({ at: Date.now(), uid: String(uid) }));
  } catch (_) {}
  window.__masterPendingOffline = true;
}
function clearMasterDirty() {
  try { localStorage.removeItem("pharma_master_dirty"); } catch (_) {}
}
if (typeof window !== "undefined") { window.markMasterDirty = markMasterDirty; window.clearMasterDirty = clearMasterDirty; }

function saveDataToStorage() {
  try {
    if (!window.MASTER_DATA) return;
    // Exclude distributorSales from pharma_master_data to keep it lightweight and under quota
    const { distributorSales, ...cleanMasterData } = window.MASTER_DATA;
    const serialized = assertPayloadBudget(cleanMasterData);
    localStorage.setItem("pharma_master_data", serialized);
    // Persist the unsynced marker before any push: closing the app offline
    // used to lose the in-memory flag, and the next pull merged over the edit.
    if (!window._suppressCloudPush) markMasterDirty();
    if (!window.__masterPushDirty) {
      window.__saveFailed = null;
      clearSaveFailureBanner();
    }
    if (typeof window.pushLocalToCloud === "function" && !window._suppressCloudPush) {
      window.pushLocalToCloud();
    }
  } catch (err) {
    const message = (err && err.message) ? String(err.message) : "Failed to save pharma_master_data.";
    window.__saveFailed = { at: Date.now(), message };
    showSaveFailureBanner(message);
    console.error("Error saving pharma_master_data to localStorage:", err);
    throw err;
  }
}

if (typeof window !== "undefined") {
  window.MAX_MASTER_PAYLOAD_BYTES = MAX_MASTER_PAYLOAD_BYTES;
  window.assertPayloadBudget = assertPayloadBudget;
  window.showSaveFailureBanner = showSaveFailureBanner;
  window.clearSaveFailureBanner = clearSaveFailureBanner;
}

const PharmaIDB = (() => {
  const DB_NAME = "pharma_care_idb";
  const STORE_NAME = "kv";
  let dbPromise = null;
  function openDB() {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return dbPromise;
  }
  return {
    async get(key) {
      const db = await openDB();
      if (!db) return null;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, "readonly");
          const req = tx.objectStore(STORE_NAME).get(key);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      });
    },
    async del(key) {
      const db = await openDB();
      if (!db) return false;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, "readwrite");
          tx.objectStore(STORE_NAME).delete(key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (_) { resolve(false); }
      });
    },
    async clearPrefix(prefix) {
      const db = await openDB();
      if (!db) return false;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, "readwrite");
          const store = tx.objectStore(STORE_NAME);
          const req = store.openCursor();
          req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) return;
            if (String(cursor.key).indexOf(prefix) === 0) cursor.delete();
            cursor.continue();
          };
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (_) { resolve(false); }
      });
    },
    async set(key, value) {
      const db = await openDB();
      if (!db) return false;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, "readwrite");
          const req = tx.objectStore(STORE_NAME).put(value, key);
          req.onsuccess = () => resolve(true);
          req.onerror = () => resolve(false);
        } catch (_) {
          resolve(false);
        }
      });
    },
  };
})();
window.PharmaIDB = PharmaIDB;

function isSyntheticSalesRowLocal(row) {
  return !row || typeof row !== "object" || row.id == null || String(row.id).trim() === "" || /^sum_\d+$/.test(String(row.id).trim());
}

function saveSalesDataToStorage() {
  if (!window.MASTER_DATA) return;
  const sales = window.MASTER_DATA.distributorSales || [];
  const syncMode = typeof window.getSalesSyncModeForPage === "function" ? window.getSalesSyncModeForPage() : "full";
  if (syncMode === "summary" || (Array.isArray(sales) && sales.some(isSyntheticSalesRowLocal))) {
    return;
  }
  if (sales.length <= 5000) {
    try {
      localStorage.setItem("pharma_sales_data", JSON.stringify(sales));
    } catch (err) {
      console.warn("localStorage quota exceeded or unavailable for pharma_sales_data:", err);
    }
  } else {
    try { localStorage.removeItem("pharma_sales_data"); } catch (_) {}
  }
  try {
    PharmaIDB.set("distributor_sales_v1", { payload: sales, updatedAtMs: Date.now() });
  } catch (_) {}
  try { if (!window._suppressCloudPush) localStorage.setItem("pharma_sales_dirty", String(Date.now())); } catch (_) {}
  try {
    if (window.PHARMA_SALES_API !== true && typeof window.pushSalesToCloud === "function" && !window._suppressCloudPush) {
      window.pushSalesToCloud();
    }
  } catch (err) {
    console.error("Error pushing sales to cloud:", err);
  }
}

const MASTER_DATA = loadDataFromStorage();
window.MASTER_DATA = MASTER_DATA;
window.saveDataToStorage = saveDataToStorage;
window.saveSalesDataToStorage = saveSalesDataToStorage;
window.loadDataFromStorage = loadDataFromStorage;

// Hydrate large distributorSales (>5000 rows) from IndexedDB immediately on startup
if (typeof PharmaIDB !== "undefined" && PharmaIDB && typeof PharmaIDB.get === "function") {
  PharmaIDB.get("distributor_sales_v1").then((cached) => {
    if (cached && Array.isArray(cached.payload) && cached.payload.length > 0 && !cached.payload.some(isSyntheticSalesRowLocal)) {
      if (!MASTER_DATA.distributorSales || MASTER_DATA.distributorSales.length === 0) {
        MASTER_DATA.distributorSales = cached.payload;
        document.dispatchEvent(new CustomEvent("pharma:storage:synced", { detail: { key: "pharma_sales_data", source: "idb" } }));
      }
    }
  }).catch(() => {});
}

// Cross-tab synchronization: keep in-memory MASTER_DATA in sync across multiple tabs
window.addEventListener("storage", (e) => {
  if (e.key === "pharma_master_data" && e.newValue) {
    if (window.__masterPushDirty) return;
    try {
      const fresh = JSON.parse(e.newValue);
      if (window.MASTER_DATA && typeof fresh === "object") {
        Object.assign(window.MASTER_DATA, fresh);
        document.dispatchEvent(new CustomEvent("pharma:storage:synced", { detail: { key: "pharma_master_data" } }));
        if (typeof window.updateWorkflowNotifUI === "function") {
          window.updateWorkflowNotifUI();
        }
      }
    } catch (err) {
      console.warn("[StorageSync] Failed to sync master data across tabs:", err);
    }
  }
  if (e.key === "pharma_sales_data" && e.newValue) {
    try {
      const freshSales = JSON.parse(e.newValue);
      if (window.MASTER_DATA && Array.isArray(freshSales)) {
        window.MASTER_DATA.distributorSales = freshSales;
        document.dispatchEvent(new CustomEvent("pharma:storage:synced", { detail: { key: "pharma_sales_data" } }));
      }
    } catch (err) {
      console.warn("[StorageSync] Failed to sync sales data across tabs:", err);
    }
  }
  if (e.key === "pharma_company_settings" && e.newValue) {
    try {
      const freshCs = JSON.parse(e.newValue);
      if (window.MASTER_DATA) {
        window.MASTER_DATA.companySettings = freshCs;
        document.dispatchEvent(new CustomEvent("pharma:storage:synced", { detail: { key: "pharma_company_settings" } }));
      }
    } catch (err) {}
  }
});

