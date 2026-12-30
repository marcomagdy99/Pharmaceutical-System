/**
 * @file store.js
 * @description Centralized State Store with automatic persistence, single source of truth,
 * and historical territory tracking (Relational Assignment History Architecture).
 */

(function () {
  if (!window.MASTER_DATA) {
    console.warn(
      "store.js: window.MASTER_DATA not yet loaded, initializing empty container.",
    );
    window.MASTER_DATA = {};
  }

  // Ensure territory history table exists
  if (!Array.isArray(window.MASTER_DATA.territoryHistory)) {
    window.MASTER_DATA.territoryHistory = [];
  }

  const LEGACY_DIST_MAP = {
    dist1: "dist_1790626000001",
    dist2: "dist_1790626000002",
    dist3: "dist_1790626000003",
  };

  function normalizeDistId(id) {
    return (id && LEGACY_DIST_MAP[id]) ? LEGACY_DIST_MAP[id] : id;
  }

  function normArabicKey(s) {
    return String(s || "")
      .trim()
      .toLowerCase()
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/[ًٌٍَُِّْـ]/g, "")
      .replace(/\s+/g, " ");
  }

  // Pharmacy identity for overrides: Arabic name variants match, and a
  // numeric code ignores leading zeros (00123 = 123) and Arabic-Indic digits.
  function normPharmacyCode(code) {
    let c = String(code == null ? "" : code).trim().toLowerCase();
    c = c.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d).toString());
    c = c.replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d).toString());
    if (/^\d+\.0+$/.test(c)) c = c.split(".")[0];
    if (/^\d+$/.test(c)) c = c.replace(/^0+(?=\d)/, "");
    return c;
  }
  function pharmacyIdentityMatches(aCode, aName, bCode, bName) {
    const ac = normPharmacyCode(aCode);
    const bc = normPharmacyCode(bCode);
    if (ac && bc) return ac === bc;
    const an = normArabicKey(aName);
    const bn = normArabicKey(bName);
    return Boolean(an && bn && an === bn);
  }

  let _idSeq = 0;
  function nextStoreId(prefix) {
    if (typeof window.genId === "function") {
      return window.genId(prefix);
    }
    _idSeq = (_idSeq + 1) % 100000;
    return prefix + Date.now() + "_" + _idSeq + "_" + Math.random().toString(36).slice(2, 6);
  }

  function getNowIso() {
    return ((window.getSystemDate && window.getSystemDate()) || new Date()).toISOString();
  }

  function _isUserInSubtreeLocal(targetUserId, managerId, users) {
    if (!targetUserId || !managerId) return false;
    const list = Array.isArray(users) ? users : (window.MASTER_DATA.users || []);
    let curr = list.find((u) => u.id === targetUserId);
    const visited = new Set();
    let depth = 0;
    while (curr && depth < 10) {
      if (visited.has(curr.id)) break;
      visited.add(curr.id);
      if (curr.managerId === managerId || curr.dmId === managerId) return true;
      const nextId = curr.managerId || curr.dmId;
      if (!nextId) break;
      curr = list.find((u) => u.id === nextId);
      depth++;
    }
    return false;
  }

  function normalizeRoleLocal(role) {
    if (typeof window.normalizeRole === "function") {
      return window.normalizeRole(role);
    }
    const r = String(role || "").toLowerCase().trim();
    if (r === "dm" || r === "district manager") return "district_manager";
    if (r === "lm" || r === "line manager") return "line_manager";
    if (r === "bu" || r === "business unit") return "business_unit";
    if (r === "rep" || r === "medical rep") return "medical_rep";
    if (r === "pm" || r === "product manager") return "product_manager";
    return r;
  }

  function isRepUserLocal(u) {
    if (!u) return false;
    if (typeof window.isRepRole === "function") return window.isRepRole(u);
    return normalizeRoleLocal(u.role) === "medical_rep";
  }

  function resolveRepHierarchyChain(repId, areaObj = null, lineId = null) {
    const users = window.MASTER_DATA.users || [];
    let dmId = null;
    let lmId = null;

    if (repId) {
      const rep = users.find((u) => u.id === repId);
      if (rep) {
        const directMgrId = rep.dmId || rep.managerId || null;
        if (directMgrId) {
          const directMgr = users.find((u) => u.id === directMgrId);
          if (directMgr) {
            const mgrRole = normalizeRoleLocal(directMgr.role);
            if (mgrRole === "line_manager") {
              lmId = directMgr.id;
            } else if (mgrRole === "business_unit") {
              // Do not place a BU manager into dmId
            } else {
              dmId = directMgr.id;
              if (directMgr.managerId) {
                const upperMgr = users.find((u) => u.id === directMgr.managerId);
                if (upperMgr && normalizeRoleLocal(upperMgr.role) !== "business_unit") {
                  lmId = upperMgr.id;
                }
              }
            }
          } else {
            dmId = directMgrId;
          }
        }
        if (!lmId && rep.managerId && rep.managerId !== directMgrId) {
          const mgr = users.find((u) => u.id === rep.managerId);
          if (mgr && normalizeRoleLocal(mgr.role) === "line_manager") {
            lmId = mgr.id;
          }
        }
      }
    } else if (areaObj) {
      const areaDmId = typeof window.getAreaManagerId === "function"
        ? window.getAreaManagerId(areaObj, users)
        : (areaObj.dmId || areaObj.districtManagerId || null);
      if (areaDmId) {
        dmId = areaDmId;
        const dm = users.find((u) => u.id === areaDmId);
        if (dm && dm.managerId) {
          const upperMgr = users.find((u) => u.id === dm.managerId);
          if (upperMgr && normalizeRoleLocal(upperMgr.role) === "line_manager") {
            lmId = upperMgr.id;
          } else if (!upperMgr && dm.managerId) {
            lmId = dm.managerId;
          }
        }
      } else if (areaObj.lmId || areaObj.managerId) {
        const lmCand = users.find((u) => u.id === (areaObj.lmId || areaObj.managerId));
        if (lmCand && normalizeRoleLocal(lmCand.role) === "line_manager") {
          lmId = lmCand.id;
        }
      }
    }

    const effLineId = lineId || (areaObj ? areaObj.lineId : null);
    if (!lmId && effLineId) {
      const lineObj = (window.MASTER_DATA.productLines || []).find((l) => l.id === effLineId);
      if (lineObj && lineObj.lineManagerId) lmId = lineObj.lineManagerId;
    }

    return { dmId, lmId };
  }

  let _suppressAutoSaveDepth = 0;
  function autoSave(entity, action, payload) {
    if (_suppressAutoSaveDepth > 0) return;
    if (entity === "distributorSales" || entity === "sales") {
      if (typeof window.saveSalesDataToStorage === "function") {
        window.saveSalesDataToStorage();
      } else if (typeof window.saveDataToStorage === "function") {
        window.saveDataToStorage();
      }
    } else if (entity === "visits") {
      if (typeof window.saveDataToStorage === "function") {
        window.saveDataToStorage();
      }
      if (typeof window.syncVisitToCloud === "function") {
        // The row is unsynced until the server confirms it. Leaving that unset is what
        // made the first reconnect after a deploy re-post the whole local list.
        if (payload && typeof payload === "object" && action !== "delete") {
          payload.syncedToCloud = false;
        }
        const persistVisitState = () => {
          if (typeof window.store?.visits?._writeCache === "function") window.store.visits._writeCache();
          if (typeof window.saveDataToStorage === "function") {
            const prevSup = window._suppressCloudPush;
            window._suppressCloudPush = true;
            try { window.saveDataToStorage(); } catch (_) {}
            window._suppressCloudPush = prevSup;
          }
        };
        Promise.resolve(window.syncVisitToCloud(action, payload))
          .then((ok) => {
            if (payload && typeof payload === "object" && action === "delete") {
              if (ok) {
                try {
                  const q = JSON.parse(localStorage.getItem("pharma_visit_delete_queue") || "[]").filter((id) => String(id) !== String(payload.id));
                  localStorage.setItem("pharma_visit_delete_queue", JSON.stringify(q));
                } catch (_) {}
              }
              if (!ok && (typeof navigator === "undefined" || navigator.onLine !== false) && typeof window.showToast === "function") {
                window.showToast("Visit delete was not confirmed by the server.", "warning");
              }
              return;
            }
            if (payload && typeof payload === "object" && action !== "delete") {
              if (ok) {
                payload.syncedToCloud = true;
                payload.syncedAt = new Date().toISOString();
                delete payload.syncConflict;
                persistVisitState();
              } else {
                payload.syncedToCloud = false;
                persistVisitState();
                const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
                if (isOnline && !payload.syncConflict && typeof window.showToast === "function") {
                  window.showToast("Visit saved locally only — server did not accept it yet.", "warning");
                }
              }
            }
          })
          .catch(() => {
            if (payload && typeof payload === "object" && action === "delete") {
              if (typeof window.showToast === "function") {
                window.showToast("Visit delete failed to reach the server.", "warning");
              }
              return;
            }
            if (payload && typeof payload === "object" && action !== "delete") {
              payload.syncedToCloud = false;
              persistVisitState();
            }
          });
      }
    } else {
      if (typeof window.saveDataToStorage === "function") {
        window.saveDataToStorage();
      }
    }
    document.dispatchEvent(
      new CustomEvent("pharma:store:changed", {
        detail: { entity, action, payload },
      }),
    );
  }

  // Helper for Territory Assignment History Logging (Pulpo CRM Architecture)
  function logTerritoryHistoryChange(areaId, oldRepId, newRepId) {
    if (!window.MASTER_DATA.territoryHistory) {
      window.MASTER_DATA.territoryHistory = [];
    }
    const history = window.MASTER_DATA.territoryHistory;
    const now = getNowIso();

    // 1. Close previous active log if assigned to someone else
    if (oldRepId && oldRepId !== newRepId) {
      const activeLog = history.find(
        (h) => h.areaId === areaId && h.repId === oldRepId && !h.endDate
      );
      if (activeLog) {
        activeLog.endDate = now;
      }
    }

    // 2. Open new assignment log if a rep is assigned
    if (newRepId && oldRepId !== newRepId) {
      history.push({
        id: nextStoreId("th_"),
        areaId: areaId,
        repId: newRepId,
        startDate: now,
        endDate: null
      });
    }

    autoSave("territoryHistory", "change", { areaId, oldRepId, newRepId, timestamp: now });
  }

  const store = {
    // ==========================================
    // Section: Users Module
    // ==========================================
    users: {
      getAll() {
        return window.MASTER_DATA.users || [];
      },
      getById(id) {
        return (window.MASTER_DATA.users || []).find((u) => u.id === id);
      },
      getReps() {
        return (window.MASTER_DATA.users || []).filter(
          (u) => isRepUserLocal(u) && u.status !== "Inactive",
        );
      },
      save(userObj) {
        if (!window.MASTER_DATA.users) window.MASTER_DATA.users = [];
        if (!userObj.id || typeof userObj.id !== "string" || !userObj.id.trim()) {
          userObj.id = nextStoreId("u_");
        }
        const users = window.MASTER_DATA.users;
        const idx = users.findIndex((u) => u.id === userObj.id);
        let savedUser;
        let shouldSyncAreas = false;
        if (idx >= 0) {
          const prev = users[idx];
          users[idx] = { ...prev, ...userObj };
          savedUser = users[idx];
          shouldSyncAreas =
            prev.status !== savedUser.status ||
            prev.role !== savedUser.role ||
            prev.lineId !== savedUser.lineId ||
            prev.managerId !== savedUser.managerId ||
            prev.dmId !== savedUser.dmId ||
            JSON.stringify(prev.lineIds || []) !== JSON.stringify(savedUser.lineIds || []);
        } else {
          users.unshift(userObj);
          savedUser = users[0];
        }
        if (shouldSyncAreas) {
          this.syncAreasFromStore();
        }
        autoSave("users", idx >= 0 ? "update" : "create", savedUser);
        if (idx >= 0 && window.EntityApi && typeof window.EntityApi.isEnabled === "function" && window.EntityApi.isEnabled()) {
          const cur = (window.currentUser && window.currentUser.id) ? String(window.currentUser.id) : "";
          const isSelf = Boolean(cur && String(savedUser.id) === cur);
          const apiCall = isSelf
            ? window.EntityApi.updateMe({
                name: savedUser.name,
                phone: savedUser.phone,
                lang: savedUser.lang,
                photoURL: savedUser.photoURL
              })
            : window.EntityApi.updateUser(savedUser.id, {
                name: savedUser.name,
                phone: savedUser.phone,
                title: savedUser.title,
                status: savedUser.status,
                role: savedUser.role,
                managerId: savedUser.managerId,
                lineId: savedUser.lineId,
                lineIds: savedUser.lineIds,
                areaId: savedUser.areaId,
                areaIds: savedUser.areaIds,
                productIds: savedUser.productIds
              });
          Promise.resolve(apiCall).catch((err) => {
            console.warn("[EntityApi] Failed to mirror user save:", err && err.message ? err.message : err);
          });
        }
        return savedUser;
      },
      /**
       * Singular-area setter. Synchronizes both area name and areaId,
       * explicitly setting null if unassigned to prevent data corruption.
       */
      updateArea(userId, areaName, areaId) {
        const u = this.getById(userId);
        if (u) {
          u.area = areaName || null;
          u.areaId = areaId || null;
          autoSave("users", "updateArea", { userId, areaName, areaId });
        }
      },
      /**
       * Returns every Area record currently assigned to this rep.
       */
      getAreas(userId) {
        return (window.MASTER_DATA.areas || []).filter(
          (a) => a.repId === userId,
        );
      },
      /**
       * Recomputes each user's area fields from the Areas list.
       */
      syncAreasFromStore() {
        const areas = window.MASTER_DATA.areas || [];
        const users = window.MASTER_DATA.users || [];
        const doctors = window.MASTER_DATA.doctors || [];
        const pharmacies = window.MASTER_DATA.pharmacies || [];
        const hospitals = window.MASTER_DATA.hospitals || [];

        // 1. Clean up invalid/stale area assignments where rep was transferred or no longer in the area's line
        areas.forEach((a) => {
          if (!a.repId) return;
          const rep = users.find((u) => u.id === a.repId);
          const isRepRole = isRepUserLocal(rep);
          const repLines = rep ? (Array.isArray(rep.lineIds) && rep.lineIds.length > 0 ? rep.lineIds : (rep.lineId ? [rep.lineId] : [])) : [];
          const lineMismatch = a.lineId && repLines.length > 0 && !repLines.includes(a.lineId);

          if (!rep || rep.status === "Inactive" || !isRepRole || lineMismatch) {
            const oldRepId = a.repId;
            a.repId = null;
            a.repName = null;
            if (typeof store.areas.reassignAreaCustomers === "function") {
              store.areas.reassignAreaCustomers(a.id, null, a.name);
            }
            if (store.distributorSales && typeof store.distributorSales.rematchAreaSales === "function") {
              store.distributorSales.rematchAreaSales(a.id, null);
            }
            logTerritoryHistoryChange(a.id, oldRepId, null);
          }
        });

        // 2. Recompute each user's area fields from the verified areas list
        users.forEach((u) => {
          const repAreas = areas.filter((a) => a.repId === u.id);
          u.areaIds = repAreas.map((a) => a.id);
          u.area = repAreas.length
            ? repAreas.map((a) => a.name).join(", ")
            : null;
          u.areaId = repAreas.length ? repAreas[0].id : null;
        });

        // 3. Keep customer (doctor, pharmacy, hospital) rep, line, and manager chain in sync with their assigned area
        const syncCustomerList = (list) => {
          list.forEach((rec) => {
            if (!rec.areaId && rec.area) {
              const targetName = rec.area.toLowerCase().trim();
              const matchArea = (rec.lineId && areas.find((x) => x.name && x.name.toLowerCase().trim() === targetName && x.lineId === rec.lineId))
                || (!rec.lineId ? areas.find((x) => x.name && x.name.toLowerCase().trim() === targetName) : null);
              if (matchArea) rec.areaId = matchArea.id;
            }
            if (!rec.areaId && rec.repId) {
              const repAreas = areas.filter((x) => x.repId === rec.repId);
              if (repAreas.length === 1) rec.areaId = repAreas[0].id;
            }
            if (!rec.areaId) return;
            const a = areas.find((x) => x.id === rec.areaId);
            if (a) {
              if (a.lineId) rec.lineId = a.lineId;
              const nextRepId = a.repId || null;
              if (rec.repId !== nextRepId) {
                rec.repId = nextRepId;
              }
              const { dmId, lmId } = resolveRepHierarchyChain(nextRepId, a, a.lineId || rec.lineId || null);
              rec.dmId = dmId;
              rec.lmId = lmId;
              if (a.name) rec.area = a.name;
            }
          });
        };
        syncCustomerList(doctors);
        syncCustomerList(pharmacies);
        syncCustomerList(hospitals);
      },
    },



    // ==========================================
    // Section: Areas Module
    // ==========================================
    areas: {
      getAll() {
        return window.MASTER_DATA.areas || [];
      },
      getById(id) {
        return (window.MASTER_DATA.areas || []).find((a) => a.id === id);
      },
      getNameById(id) {
        const a = this.getById(id);
        return a ? a.name : null;
      },
      getByRep(repId) {
        return (window.MASTER_DATA.areas || []).filter(
          (a) => a.repId === repId,
        );
      },
      /**
       * Returns all areas belonging to a specific product line.
       * Falls back to all areas if lineId is null/undefined (backward compat).
       */
      getByLine(lineId) {
        if (!lineId) return this.getAll();
        return (window.MASTER_DATA.areas || []).filter(
          (a) => a.lineId === lineId || (!a.lineId && lineId === this._defaultLineId()),
        );
      },
      /**
       * Returns active medical reps belonging to a specific product line.
       */
      getRepsByLine(lineId) {
        const allReps = store.users.getReps();
        if (!lineId) return allReps;
        return allReps.filter(
          (r) => r.lineId === lineId || (r.lineIds && r.lineIds.includes(lineId)),
        );
      },
      /**
       * Returns the default (first) line ID for backward compatibility
       * with areas that have no lineId assigned yet.
       */
      _defaultLineId() {
        const lines = (window.MASTER_DATA.productLines || []);
        return lines.length > 0 ? lines[0].id : null;
      },
      /**
       * Finds an area by alias text, optionally scoped to a specific line.
       * If lineId is provided, only returns areas belonging to that line.
       */
      findByAliasTextForLine(distributorId, rawText, lineId) {
        if (!rawText) return null;
        const normalized = normArabicKey(rawText);
        const defaultLine = this._defaultLineId();
        const legacyDistMap = { dist1: "dist_1790626000001", dist2: "dist_1790626000002", dist3: "dist_1790626000003" };
        const targetDist = legacyDistMap[distributorId] || distributorId;
        const matches = (window.MASTER_DATA.areas || []).filter(
          (a) => {
            // Line filter: match if area belongs to the given line
            if (lineId) {
              const areaLine = a.lineId || defaultLine;
              if (areaLine !== lineId) return false;
            }
            return (
              Array.isArray(a.aliases) &&
              a.aliases.some(
                (al) => {
                  const alDist = legacyDistMap[al.distributorId] || al.distributorId;
                  return (
                    (alDist === targetDist || al.distributorId === distributorId) &&
                    normArabicKey(al.rawText) === normalized
                  );
                },
              )
            );
          },
        );
        // Marco, 2026-12-30: never guess. The product's line resolves
        // cross-line matches; still ambiguous inside that line stays
        // Pending for a manual choice.
        return matches.length === 1 ? matches[0] : null;
      },
      /**
       * Records that `rawText` from `distributorId`'s sheets refers to
       * this area (e.g. "FAYOUM ETSA" from Ibn Sina -> the "Fayoum" area).
       * Matching is case/whitespace/Arabic-variant insensitive; it
       * does not try to guess partial or fuzzy matches.
       */
      addAlias(areaId, distributorId, rawText) {
        const area = this.getById(areaId);
        if (!area || !rawText) return;
        const normalized = normArabicKey(rawText);
        const targetDist = normalizeDistId(distributorId);
        const targetNameNormalized = normArabicKey(area.name);

        const allAreas = window.MASTER_DATA && Array.isArray(window.MASTER_DATA.areas) ? window.MASTER_DATA.areas : [];
        
        // 1. Remove this alias from any area with a different geographic name,
        // and from same-name areas in the chosen area's own line: the manual
        // choice must be the only match inside that line (cross-line copies
        // stay, each line resolves to its own area).
        const chosenLineId = area.lineId || this._defaultLineId();
        allAreas.forEach((otherArea) => {
          const sameNameSameLine = normArabicKey(otherArea.name) === targetNameNormalized
            && otherArea.id !== area.id
            && (otherArea.lineId || this._defaultLineId()) === chosenLineId;
          if ((normArabicKey(otherArea.name) !== targetNameNormalized || sameNameSameLine) && Array.isArray(otherArea.aliases)) {
            otherArea.aliases = otherArea.aliases.filter(
              (al) =>
                !((normalizeDistId(al.distributorId) === targetDist || al.distributorId === distributorId) &&
                  normArabicKey(al.rawText) === normalized)
            );
          }
        });

        // 2. Add alias to areas matching this geographic name across all
        // lines, except same-line duplicates of the chosen area (above).
        allAreas.forEach((matchingArea) => {
          const sameLineDuplicate = matchingArea.id !== area.id
            && (matchingArea.lineId || this._defaultLineId()) === chosenLineId;
          if (normArabicKey(matchingArea.name) === targetNameNormalized && !sameLineDuplicate) {
            if (!Array.isArray(matchingArea.aliases)) matchingArea.aliases = [];
            const exists = matchingArea.aliases.some(
              (al) =>
                (normalizeDistId(al.distributorId) === targetDist || al.distributorId === distributorId) &&
                normArabicKey(al.rawText) === normalized,
            );
            if (!exists) {
              matchingArea.aliases.push({ distributorId: targetDist, rawText: String(rawText).trim() });
            }
          }
        });

        autoSave("areas", "addAlias", { areaId, areaName: area.name, distributorId: targetDist, rawText });
      },
      /**
       * Removes an alias mapping from an area and clears sales row attribution for that raw text across all lines.
       */
      removeAlias(areaId, distributorId, rawText) {
        const area = this.getById(areaId);
        if (!area || !rawText) return false;
        const normalized = normArabicKey(rawText);
        const targetDist = normalizeDistId(distributorId);
        const targetNameNormalized = normArabicKey(area.name);

        const allAreas = window.MASTER_DATA && Array.isArray(window.MASTER_DATA.areas) ? window.MASTER_DATA.areas : [];
        let anyRemoved = false;

        allAreas.forEach((matchingArea) => {
          if (normArabicKey(matchingArea.name) === targetNameNormalized && Array.isArray(matchingArea.aliases)) {
            const initialLen = matchingArea.aliases.length;
            matchingArea.aliases = matchingArea.aliases.filter(
              (al) =>
                !((normalizeDistId(al.distributorId) === targetDist || al.distributorId === distributorId) && normArabicKey(al.rawText) === normalized)
            );
            if (matchingArea.aliases.length < initialLen) anyRemoved = true;
          }
        });

        if (anyRemoved) {
          if (store.distributorSales && typeof store.distributorSales.unmatchAliasRows === "function") {
            store.distributorSales.unmatchAliasRows(distributorId, rawText);
          }
          autoSave("areas", "removeAlias", { areaId, areaName: area.name, distributorId: targetDist, rawText });
        }
        return anyRemoved;
      },
      /**
       * Returns all active mapped area aliases across all areas (deduplicated by geographic area).
       */
      getAllAliases() {
        const result = [];
        const seen = new Set();
        (window.MASTER_DATA.areas || []).forEach((a) => {
          if (Array.isArray(a.aliases)) {
            a.aliases.forEach((al) => {
              const key = `${al.distributorId}||${String(al.rawText).trim().toLowerCase()}||${String(a.name).trim().toLowerCase()}`;
              if (!seen.has(key)) {
                seen.add(key);
                result.push({
                  areaId: a.id,
                  areaName: a.name,
                  areaCode: a.code || "",
                  lineId: a.lineId || null,
                  distributorId: al.distributorId,
                  rawText: al.rawText,
                });
              }
            });
          }
        });
        return result;
      },
      /**
       * Finds the Area (if any) whose alias list has this exact raw text
       * for this distributor.
       */
      findByAliasText(distributorId, rawText) {
        if (!rawText) return null;
        const normalized = normArabicKey(rawText);
        const legacyDistMap = { dist1: "dist_1790626000001", dist2: "dist_1790626000002", dist3: "dist_1790626000003" };
        const targetDist = legacyDistMap[distributorId] || distributorId;
        const matches = (window.MASTER_DATA.areas || []).filter(
          (a) =>
            Array.isArray(a.aliases) &&
            a.aliases.some(
              (al) => {
                const alDist = legacyDistMap[al.distributorId] || al.distributorId;
                return (
                  (alDist === targetDist || al.distributorId === distributorId) &&
                  normArabicKey(al.rawText) === normalized
                );
              },
            ),
        );
        if (!matches.length) return null;
        // Prefer an area that has an assigned rep over a vacant one
        return matches.find((a) => a.repId) || matches[0];
      },
      _normBrickText(s) {
        return String(s || "")
          .trim()
          .toLowerCase()
          .replace(/[أإآ]/g, "ا")
          .replace(/ة/g, "ه")
          .replace(/ى/g, "ي")
          .replace(/[ًٌٍَُِّْـ]/g, "")
          .replace(/[-\\/,]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
      },
      _getCrmBrickIndex() {
        if (typeof window === "undefined" || !Array.isArray(window.CRM_IMS_MASTER_BRICKS)) return null;
        if (this._crmIndex && this._crmIndexLen === window.CRM_IMS_MASTER_BRICKS.length) {
          return this._crmIndex;
        }
        const byCode = new Map();
        const byNormName = new Map();
        const entries = window.CRM_IMS_MASTER_BRICKS.map((b) => {
          const bNameOnly = this._normBrickText(b.name);
          const bCrm = this._normBrickText(b.crmCode);
          const bIms = this._normBrickText(b.imsCode);
          const bImsName = this._normBrickText(b.imsName);
          const nScope = b.scopeText ? this._normBrickText(b.scopeText) : "";
          const entry = {
            raw: b,
            bNameOnly,
            bNameOnlyCompact: bNameOnly.replace(/\s+/g, ""),
            bCrm,
            bIms,
            bImsName,
            bImsNameCompact: bImsName.replace(/\s+/g, ""),
            imsRx: bIms ? new RegExp("(?:^|[^a-z0-9])" + bIms + "(?:[^a-z0-9]|$)", "i") : null,
            subAreas: Array.isArray(b.subAreas)
              ? b.subAreas.map((sa) => {
                  const nsa = this._normBrickText(sa);
                  return { nsa, compact: nsa.replace(/\s+/g, "") };
                }).filter((x) => x.nsa)
              : [],
            nScope,
            nScopeCompact: nScope.replace(/\s+/g, ""),
          };
          if (b.id) byCode.set(String(b.id).toUpperCase(), entry);
          if (b.imsCode) byCode.set(String(b.imsCode).toUpperCase(), entry);
          if (bNameOnly) byNormName.set(bNameOnly, entry);
          if (bCrm) byNormName.set(bCrm, entry);
          if (bIms) byNormName.set(bIms, entry);
          return entry;
        });
        this._crmIndex = { byCode, byNormName, entries };
        this._crmIndexLen = window.CRM_IMS_MASTER_BRICKS.length;
        return this._crmIndex;
      },
      /**
       * Scores how well an assigned IMS brick matches the raw sheet territory text (0 = no match),
       * handling Arabic normalization, space-collapsed exact matches, word-boundary matching,
       * and prioritizing primary brick/IMS names over sub-areas or scope text.
       */
      _brickMatchScore(brickName, sheetText) {
        if (!brickName || !sheetText) return 0;
        const hasWholePhrase = (haystack, needle) => {
          if (!haystack || !needle || needle.length < 2) return false;
          return (" " + haystack + " ").includes(" " + needle + " ");
        };

        const nb = this._normBrickText(brickName);
        const ns = this._normBrickText(sheetText);
        if (!nb || !ns) return 0;
        const nbCompact = nb.replace(/\s+/g, "");
        const nsCompact = ns.replace(/\s+/g, "");

        let bestScore = 0;
        if (nb === ns || (nsCompact.length >= 3 && nbCompact === nsCompact)) {
          bestScore = Math.max(bestScore, 100);
        } else if (hasWholePhrase(nb, ns) || hasWholePhrase(ns, nb)) {
          bestScore = Math.max(bestScore, 80);
        }

        // CRM / IMS Bricks hierarchy matching (using pre-indexed lookup)
        const crmIdx = this._getCrmBrickIndex();
        if (crmIdx) {
          const codeMatch = String(brickName).match(/\[(B\d+)\]/i);
          let crmEntry = codeMatch ? crmIdx.byCode.get(codeMatch[1].toUpperCase()) : null;
          if (!crmEntry) {
            crmEntry = crmIdx.byNormName.get(nb) || crmIdx.entries.find((e) =>
              (e.imsRx && e.imsRx.test(brickName)) || (e.bCrm && nb.includes(e.bCrm))
            );
          }
          if (crmEntry) {
            const { bIms, bCrm, bImsName, bImsNameCompact, bNameOnly, bNameOnlyCompact, subAreas, nScope, nScopeCompact } = crmEntry;
            if (bIms === ns || bCrm === ns || bImsName === ns || bNameOnly === ns) {
              bestScore = Math.max(bestScore, 95);
            } else if (
              nsCompact.length >= 3 &&
              (bImsNameCompact === nsCompact || bNameOnlyCompact === nsCompact)
            ) {
              bestScore = Math.max(bestScore, 90);
            } else if (
              hasWholePhrase(bImsName, ns) ||
              hasWholePhrase(bNameOnly, ns) ||
              (bImsName.length >= 3 && hasWholePhrase(ns, bImsName))
            ) {
              bestScore = Math.max(bestScore, 75);
            }

            for (let i = 0; i < subAreas.length; i++) {
              const { nsa, compact } = subAreas[i];
              if (nsa === ns || (nsCompact.length >= 3 && compact === nsCompact)) {
                bestScore = Math.max(bestScore, 60);
                break;
              } else if (hasWholePhrase(nsa, ns) || hasWholePhrase(ns, nsa)) {
                bestScore = Math.max(bestScore, 45);
              }
            }

            if (nScope) {
              if (hasWholePhrase(nScope, ns)) {
                bestScore = Math.max(bestScore, 25);
              } else if (nsCompact.length >= 5 && nScopeCompact.includes(nsCompact)) {
                bestScore = Math.max(bestScore, 20);
              }
            }
          }
        }

        const aliases = {
          nasr: "نصر",
          dokki: "دقي",
          maadi: "معادي",
          giza: "جيزه",
          october: "اكتوبر",
          helwan: "حلوان",
          heliopolis: "مصر الجديده",
          alex: "اسكندر",
          alexandria: "اسكندر",
          tanta: "طنطا",
          mansoura: "منصور",
          shubra: "شبرا",
          faisal: "فيصل",
          haram: "هرم",
          zamalek: "زمالك",
          mohandessin: "مهندسين",
          aswan: "اسوان",
          assiut: "اسيوط",
          sohag: "سوهاج",
          qena: "قنا",
          luxor: "اقصر",
          hurghada: "غردقه",
          sharm: "شرم",
          ismailia: "اسماعيلي",
          suez: "سويس",
          "port said": "بورسعيد",
          damietta: "دمياط",
          zagazig: "زقازيق",
          banha: "بنها",
        };

        for (const [enKey, arVal] of Object.entries(aliases)) {
          const nAr = this._normBrickText(arVal);
          if (ns.includes(enKey) && nb.includes(nAr)) {
            bestScore = Math.max(bestScore, 50);
          } else if (ns.includes(nAr) && nb.includes(enKey)) {
            bestScore = Math.max(bestScore, 85);
          }
        }
        return bestScore;
      },
      /**
       * Checks whether an assigned IMS brick matches the raw sheet territory text,
       * handling Arabic normalization (hamzas, taa-marbuta, etc.) and English aliases.
       */
      _brickMatchesText(brickName, sheetText) {
        return this._brickMatchScore(brickName, sheetText) > 0;
      },
      /**
       * Finds the Area that has this official IMS brick assigned.
       */
      findByBrickName(brickName) {
        if (!brickName) return null;
        const scored = [];
        const brickScoreCache = new Map();
        for (const a of window.MASTER_DATA.areas || []) {
          if (!Array.isArray(a.bricks)) continue;
          let maxS = 0;
          for (const b of a.bricks) {
            const bName = typeof b === "string" ? b : (b && b.name ? b.name : "");
            if (!bName) continue;
            let s = brickScoreCache.get(bName);
            if (s === undefined) {
              s = this._brickMatchScore(bName, brickName);
              brickScoreCache.set(bName, s);
            }
            if (s > maxS) maxS = s;
          }
          if (maxS > 0) scored.push({ area: a, score: maxS });
        }
        if (!scored.length) return null;
        scored.sort((x, y) => {
          if (y.score !== x.score) return y.score - x.score;
          return (y.area.repId ? 1 : 0) - (x.area.repId ? 1 : 0);
        });
        return scored[0].area;
      },
      /**
       * Finds an area by assigned IMS brick name, scoped to a specific product line.
       */
      findByBrickNameForLine(brickName, lineId) {
        if (!brickName) return null;
        const defaultLine = this._defaultLineId();
        const scored = [];
        for (const a of window.MASTER_DATA.areas || []) {
          if (lineId) {
            const areaLine = a.lineId || defaultLine;
            if (areaLine !== lineId) continue;
          }
          if (!Array.isArray(a.bricks)) continue;
          let maxS = 0;
          for (const b of a.bricks) {
            const bName = typeof b === "string" ? b : (b && b.name ? b.name : "");
            const s = this._brickMatchScore(bName, brickName);
            if (s > maxS) maxS = s;
          }
          if (maxS > 0) scored.push({ area: a, score: maxS });
        }
        if (!scored.length) return null;
        scored.sort((x, y) => y.score - x.score);
        // Marco, 2026-12-30: the product's line already scoped this; a
        // tie inside the line is ambiguous, never guess the first area.
        if (lineId && scored.length > 1 && scored[1].score === scored[0].score) return null;
        return scored[0].area;
      },
      /**
       * Finds an area by its name or code (with normalization and line scoping).
       */
      findByNameOrCode(nameOrCode, lineId = null) {
        if (!nameOrCode) return null;
        const norm = (s) =>
          String(s || "")
            .trim()
            .toLowerCase()
            .replace(/[أإآ]/g, "ا")
            .replace(/ة/g, "ه")
            .replace(/ى/g, "ي")
            .replace(/[ًٌٍَُِّْـ]/g, "")
            .replace(/[-\/,]/g, " ")
            .replace(/\s+/g, " ");

        const target = norm(nameOrCode);
        const rawTarget = String(nameOrCode).trim().toUpperCase();
        const defaultLine = this._defaultLineId();

        const exact = [];
        const partial = [];
        (window.MASTER_DATA.areas || []).forEach((a) => {
          if (lineId) {
            const areaLine = a.lineId || defaultLine;
            if (areaLine !== lineId) return;
          }
          if (a.code && a.code.trim().toUpperCase() === rawTarget) { exact.push(a); return; }
          if (a.name) {
            const na = norm(a.name);
            if (na === target) { exact.push(a); return; }
            if (target.length >= 4 && (na.includes(target) || target.includes(na))) partial.push(a);
          }
        });

        const matches = exact.length ? exact : partial;
        if (!matches.length) return null;
        // Marco, 2026-12-30: ambiguous inside the product's line stays
        // Pending for a manual choice, never guess the first area.
        if (lineId && matches.length > 1) return null;
        return matches.find((a) => a.repId) || matches[0];
      },
      save(areaObj) {
        if (!window.MASTER_DATA.areas) window.MASTER_DATA.areas = [];
        const areas = window.MASTER_DATA.areas;
        const idx = areaObj.id ? areas.findIndex((a) => a.id === areaObj.id) : -1;

        let oldRepId = null;
        const hasRepIdProp = Object.prototype.hasOwnProperty.call(areaObj, "repId");
        let newRepId = areaObj.repId || null;
        let savedArea;

        if (idx >= 0) {
          const areaId = areaObj.id || areas[idx].id;
          oldRepId = areas[idx].repId || null;
          newRepId = hasRepIdProp ? (areaObj.repId || null) : oldRepId;
          const resolvedRepName = newRepId
            ? (Object.prototype.hasOwnProperty.call(areaObj, "repName") ? (areaObj.repName || null) : (areas[idx].repName || null))
            : null;
          areas[idx] = { 
            ...areas[idx], 
            ...areaObj, 
            id: areaId,
            lineId: areaObj.lineId || areas[idx].lineId || this._defaultLineId(),
            repId: newRepId,
            repName: resolvedRepName
          };
          savedArea = areas[idx];
        } else {
          const newId = areaObj.id || nextStoreId("area_");
          savedArea = { 
            ...areaObj, 
            id: newId,
            lineId: areaObj.lineId || this._defaultLineId(),
            repId: newRepId,
            repName: newRepId ? (areaObj.repName || null) : null
          };
          areas.push(savedArea);
        }

        const currentAreaId = savedArea.id;
        _suppressAutoSaveDepth++;
        try {
          logTerritoryHistoryChange(currentAreaId, oldRepId, newRepId);

          // Reassign all doctors, pharmacies, hospitals, and targets in this area if rep changed
          if (oldRepId !== newRepId) {
            this.reassignAreaCustomers(currentAreaId, newRepId, savedArea.name || null);
            if (Array.isArray(window.MASTER_DATA && window.MASTER_DATA.targets)) {
              window.MASTER_DATA.targets.forEach((t) => {
                if (t && t.areaId === currentAreaId) {
                  t.repId = newRepId || null;
                  if (savedArea.name) t.area = savedArea.name;
                }
              });
            }
            if (store.distributorSales && typeof store.distributorSales.rematchAreaSales === "function") {
              store.distributorSales.rematchAreaSales(currentAreaId, newRepId);
            }
          }

          store.users.syncAreasFromStore();
        } finally {
          _suppressAutoSaveDepth--;
        }
        autoSave("areas", idx >= 0 ? "update" : "create", savedArea);
        return savedArea;
      },
      reassignAreaCustomers(areaId, newRepId, areaName = null, clearAreaLink = false) {
        if (!areaId) return { updatedDoctors: 0, updatedPharmacies: 0, updatedHospitals: 0 };
        const area = this.getById(areaId);
        const effectiveName = areaName || (area ? area.name : null);
        const nameLower = effectiveName ? effectiveName.toLowerCase().trim() : null;
        const { dmId, lmId } = clearAreaLink
          ? { dmId: null, lmId: null }
          : resolveRepHierarchyChain(newRepId || null, area, area ? area.lineId : null);

        const reassignList = (list) => {
          let count = 0;
          list.forEach((rec) => {
            const matchAreaId = rec.areaId === areaId;
            const matchAreaName =
              nameLower &&
              rec.area &&
              rec.area.toLowerCase().trim() === nameLower &&
              (!rec.areaId || rec.areaId === areaId) &&
              (!area || !area.lineId || !rec.lineId || rec.lineId === area.lineId);

            if (matchAreaId || matchAreaName) {
              if (clearAreaLink) {
                rec.repId = null;
                rec.dmId = null;
                rec.lmId = null;
                rec.areaId = null;
                rec.area = "";
              } else {
                rec.repId = newRepId || null;
                rec.dmId = dmId;
                rec.lmId = lmId;
                rec.areaId = areaId;
                if (effectiveName) rec.area = effectiveName;
              }
              count++;
            }
          });
          return count;
        };

        const updatedDoctors = reassignList((window.MASTER_DATA && window.MASTER_DATA.doctors) || []);
        const updatedPharmacies = reassignList((window.MASTER_DATA && window.MASTER_DATA.pharmacies) || []);
        const updatedHospitals = reassignList((window.MASTER_DATA && window.MASTER_DATA.hospitals) || []);

        autoSave("areas", "reassignAreaCustomers", {
          areaId,
          newRepId,
          clearAreaLink,
          areaName: effectiveName,
          updatedDoctors,
          updatedPharmacies,
          updatedHospitals,
        });

        return { updatedDoctors, updatedPharmacies, updatedHospitals };
      },
      unassignRep(areaId) {
        const area = this.getById(areaId);
        if (!area) return;
        const oldRepId = area.repId;
        area.repId = null;
        area.repName = null;

        this.reassignAreaCustomers(areaId, null, area.name);
        if (Array.isArray(window.MASTER_DATA && window.MASTER_DATA.targets)) {
          window.MASTER_DATA.targets.forEach((t) => {
            if (t && t.areaId === areaId) t.repId = null;
          });
        }
        if (store.distributorSales && typeof store.distributorSales.rematchAreaSales === "function") {
          store.distributorSales.rematchAreaSales(areaId, null);
        }
        logTerritoryHistoryChange(areaId, oldRepId, null);
        store.users.syncAreasFromStore();
        autoSave("areas", "unassignRep", { areaId });
      },
      delete(areaId) {
        const area = this.getById(areaId);
        if (area && area.repId) {
          logTerritoryHistoryChange(areaId, area.repId, null);
        }
        if (area) {
          this.reassignAreaCustomers(areaId, null, area.name, true);
          if (store.distributorSales && typeof store.distributorSales.rematchAreaSales === "function") {
            store.distributorSales.rematchAreaSales(areaId, null);
          }
        }
        if (Array.isArray(window.MASTER_DATA.bulkWeights)) {
          window.MASTER_DATA.bulkWeights = window.MASTER_DATA.bulkWeights.filter((w) => w.areaId !== areaId);
        }
        if (Array.isArray(window.MASTER_DATA.targets)) {
          window.MASTER_DATA.targets = window.MASTER_DATA.targets.filter((t) => t.areaId !== areaId);
        }
        if (Array.isArray(window.MASTER_DATA.pharmacyOverrides)) {
          window.MASTER_DATA.pharmacyOverrides = window.MASTER_DATA.pharmacyOverrides
            .filter((o) => o && (o.mode === "split" || Array.isArray(o.splits) || o.areaId !== areaId))
            .map((o) => {
              if (Array.isArray(o.splits)) {
                const kept = o.splits.filter((sp) => sp && sp.areaId !== areaId);
                if (kept.length !== o.splits.length) {
                  if (kept.length === 0) return null;
                  if (kept.length === 1) {
                    const single = { ...o, areaId: kept[0].areaId, mode: "single" };
                    if (kept[0].areaName) single.areaName = kept[0].areaName;
                    delete single.splits;
                    return single;
                  }
                  return { ...o, splits: kept };
                }
              }
              return o;
            })
            .filter(Boolean);
        }
        window.MASTER_DATA.areas = (window.MASTER_DATA.areas || []).filter(
          (a) => a.id !== areaId,
        );
        store.users.syncAreasFromStore();
        autoSave("areas", "delete", { id: areaId });
      },
      /**
       * Seeds any uncovered CRM/IMS Master Bricks (152) as initial unassigned
       * Areas for the specified Sales Line. Keeps Area names synced with Brick
       * CRM names initially while remaining fully editable/mergeable/splittable.
       */
      seedBricksForLine(lineId, options = {}) {
        const crmBricks = (typeof window !== "undefined" && Array.isArray(window.CRM_IMS_MASTER_BRICKS))
          ? window.CRM_IMS_MASTER_BRICKS
          : [];
        if (!lineId || crmBricks.length === 0) return { added: 0, total: 0 };

        const lineObj = store.productLines.getById(lineId);
        if (!lineObj || (lineObj.status && String(lineObj.status).toLowerCase() !== "active")) {
          return { added: 0, total: 0 };
        }
        if (!options.force && lineObj.bricksSeeded === true) {
          return { added: 0, total: crmBricks.length };
        }

        if (!Array.isArray(window.MASTER_DATA.areas)) window.MASTER_DATA.areas = [];
        const allAreas = window.MASTER_DATA.areas;
        const defaultLine = this._defaultLineId();
        const lineAreas = allAreas.filter(
          (a) => a.lineId === lineId || (!a.lineId && lineId === defaultLine),
        );

        const existingIds = new Set(allAreas.map((a) => a.id));
        const coveredKeys = new Set();
        const coveredCodes = new Set();
        const addKey = (val) => {
          if (val) coveredKeys.add(String(val).trim().toLowerCase());
        };

        const crmNameCounts = new Map();
        crmBricks.forEach((b) => {
          if (b.crmCode) {
            const k = String(b.crmCode).trim().toLowerCase();
            crmNameCounts.set(k, (crmNameCounts.get(k) || 0) + 1);
          }
        });

        lineAreas.forEach((a) => {
          if (a.code) coveredCodes.add(String(a.code).trim().toUpperCase());
          const hasExplicitBricks = Array.isArray(a.bricks) && a.bricks.length > 0;
          if (hasExplicitBricks) {
            a.bricks.forEach((bn) => {
              addKey(bn);
              if (typeof window.findCRMBrick === "function") {
                const mb = window.findCRMBrick(bn);
                if (mb) {
                  addKey(mb.id);
                  addKey(mb.imsCode);
                  addKey(mb.name);
                }
              }
            });
          } else if (typeof window.findCRMBrick === "function") {
            const matchByArea = window.findCRMBrick(a.code) || window.findCRMBrick(a.name);
            if (matchByArea) {
              addKey(matchByArea.id);
              addKey(matchByArea.imsCode);
              addKey(matchByArea.name);
            }
          }
        });

        const sectorPrefixes = {
          Cairo: "CAI",
          Giza: "GZA",
          Qalyubia: "QLY",
          Alex: "ALX",
          Beheira: "BHR",
          KafrElSheikh: "KFS",
          Gharbia: "GHB",
          Menoufia: "MNF",
          Dakahlia: "DKH",
          Sharkia: "SHK",
          Canal: "CNL",
          BeniSuef: "BSF",
          Minya: "MNY",
          Assiut: "AST",
          Sohag: "SHG",
          UpperSouth: "UPR",
        };

        let added = 0;
        crmBricks.forEach((b) => {
          const prefix = sectorPrefixes[b.sector] || "EGY";
          const areaCode = (b.imsCode ? `${prefix}-${b.imsCode}` : (b.id || "")).toUpperCase();
          const crmKey = b.crmCode ? String(b.crmCode).trim().toLowerCase() : "";
          const hasDuplicateCrmName = crmKey && (crmNameCounts.get(crmKey) || 0) > 1;
          const areaName = hasDuplicateCrmName && (b.imsName || b.imsCode)
            ? `${b.crmCode} (${b.imsName || b.imsCode})`
            : (b.crmCode || b.name);

          const alreadyCovered =
            (b.id && coveredKeys.has(String(b.id).toLowerCase())) ||
            (b.imsCode && coveredKeys.has(String(b.imsCode).toLowerCase())) ||
            (b.name && coveredKeys.has(String(b.name).toLowerCase())) ||
            (areaCode && coveredCodes.has(areaCode));

          if (alreadyCovered) return;

          const baseId = `area_${lineId}_${String(b.id || b.imsCode || added).toLowerCase().replace(/[^a-z0-9_-]/g, "_")}`;
          let candId = baseId;
          let suffix = 1;
          while (existingIds.has(candId)) {
            candId = `${baseId}_${suffix++}`;
          }
          existingIds.add(candId);
          if (areaCode) coveredCodes.add(areaCode);
          if (b.id) addKey(b.id);
          if (b.imsCode) addKey(b.imsCode);
          addKey(b.name);

          allAreas.push({
            id: candId,
            name: areaName,
            code: areaCode,
            repId: null,
            repName: null,
            lineId,
            bricks: [b.name],
          });
          added++;
        });

        const wasSeeded = lineObj.bricksSeeded === true;
        lineObj.bricksSeeded = true;

        if (added > 0 || !wasSeeded) {
          autoSave("areas", "seedBricksForLine", { lineId, added });
        }
        return { added, total: crmBricks.length };
      },
      /**
       * Ensures every active Sales Line has been initialized with the 152 master
       * CRM bricks at least once (without overwriting later manual edits/merges).
       */
      ensureAllLinesSeeded() {
        const crmBricks = (typeof window !== "undefined" && Array.isArray(window.CRM_IMS_MASTER_BRICKS))
          ? window.CRM_IMS_MASTER_BRICKS
          : [];
        if (crmBricks.length === 0) return 0;

        const lines = (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.productLines))
          ? window.MASTER_DATA.productLines
          : [];
        let totalAdded = 0;
        lines.forEach((l) => {
          if (l && (!l.status || String(l.status).toLowerCase() === "active") && l.bricksSeeded !== true) {
            const res = this.seedBricksForLine(l.id);
            totalAdded += res.added || 0;
          }
        });
        return totalAdded;
      },
    },

    // ==========================================
    // Section: Territory History Module (Pulpo Architecture)
    // ==========================================
    territoryHistory: {
      getAll() {
        return window.MASTER_DATA.territoryHistory || [];
      },
      getByUser(userId) {
        return (window.MASTER_DATA.territoryHistory || []).filter((h) => h.repId === userId);
      },
      getByArea(areaId) {
        return (window.MASTER_DATA.territoryHistory || []).filter((h) => h.areaId === areaId);
      },
      getActiveAssignment(areaId) {
        return (window.MASTER_DATA.territoryHistory || []).find((h) => h.areaId === areaId && !h.endDate);
      }
    },

    // ==========================================
    // Section: Visits Module
    // ==========================================
    visits: {
      // Server-authoritative. GET /api/visits is the source of truth and the API
      // scopes it to the caller's subtree, so a manager sees their people and a rep
      // sees their own. window.MASTER_DATA.visits holds only visits this device has
      // not managed to write yet, so an offline rep still sees their own work.
      _cache: [],
      _loaded: false,
      _hydrated: false,
      _loading: null,
      _offline: false,
      CACHE_KEY: "pharma_visits_cache",
      PAGE_SIZE: 500,

      /** The signed-in user, from memory or the stored session. */
      _cacheUserId() {
        try {
          if (window.currentUser && window.currentUser.id) return String(window.currentUser.id);
          const raw = localStorage.getItem("pharmaUser") || sessionStorage.getItem("pharmaUser");
          if (!raw) return "";
          const parsed = JSON.parse(raw);
          return parsed && parsed.id ? String(parsed.id) : "";
        } catch (e) {
          return "";
        }
      },
      /**
       * The cache belongs to one user. A shared device that signs an admin out and a
       * rep in must not show the admin's visits to the rep.
       */
      _cacheKey() {
        const uid = this._cacheUserId();
        return uid ? `${this.CACHE_KEY}:${uid}` : this.CACHE_KEY;
      },
      _readCache() {
        try {
          const raw = localStorage.getItem(this._cacheKey());
          const parsed = raw ? JSON.parse(raw) : [];
          return Array.isArray(parsed) ? parsed : [];
        } catch (e) {
          return [];
        }
      },
      _writeCache() {
        try {
          localStorage.setItem(this._cacheKey(), JSON.stringify(this._cache));
        } catch (e) {}
      },
      /** Drops every cached visit set on this device. Called on logout. */
      clearCache() {
        this._cache = [];
        this._loaded = false;
        this._hydrated = false;
        try {
          const doomed = [];
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.indexOf(this.CACHE_KEY) === 0) doomed.push(key);
          }
          doomed.forEach((key) => localStorage.removeItem(key));
        } catch (e) {}
      },
      /**
       * Puts the last known visits in front of the screens before the server answers.
       * Without this the first render of a cold start is empty and a slow network looks
       * like a rep with no visits.
       */
      _hydrateFromCache() {
        if (this._loaded || this._hydrated) return this._cache;
        this._hydrated = true;
        if (this._cache.length === 0) {
          this._cache = this._readCache().map((row) => this._mapRow(row));
        }
        return this._cache;
      },
      /** Tells the open screens that the server set changed. */
      _announce(action) {
        try {
          document.dispatchEvent(
            new CustomEvent("pharma:store:changed", {
              detail: { entity: "visits", action: action || "refresh", payload: this._cache },
            }),
          );
        } catch (e) {}
      },
      getPending() {
        return Array.isArray(window.MASTER_DATA.visits) ? window.MASTER_DATA.visits : [];
      },
      isLoaded() {
        return this._loaded;
      },
      isOffline() {
        return this._offline;
      },
      _authToken() {
        try {
          return sessionStorage.getItem("pharma_jwt") || localStorage.getItem("pharma_jwt") || null;
        } catch (e) {
          return null;
        }
      },
      /**
       * Loads the caller's visits from the server, newest first, paging until a
       * short page. A failed request keeps whatever is already cached: the screens
       * keep showing the last known set rather than emptying.
       */
      async refresh() {
        if (!window.USE_SUPABASE_BACKEND || !window.PHARMA_API_BASE) return { ok: false, reason: "no-backend" };
        const token = this._authToken();
        if (!token) return { ok: false, reason: "no-session" };
        // HR loads visits like Admin (full-org Calendar/Visits view); the API scopes the result.
        if (this._loading) return this._loading;
        this._loading = (async () => {
          const collected = [];
          let offset = 0;
          let truncated = false;
          try {
            for (;;) {
              const res = await fetch(`${window.PHARMA_API_BASE}/api/visits?limit=${this.PAGE_SIZE}&offset=${offset}`, {
                headers: { Authorization: `Bearer ${token}` }
              });
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              const body = await res.json().catch(() => null);
              const page = body && Array.isArray(body.data) ? body.data : [];
              collected.push(...page);
              if (page.length < this.PAGE_SIZE) break;
              offset += this.PAGE_SIZE;
              if (offset > 20000) {
                truncated = true;
                break;
              }
            }
            this._cache = collected.map((row) => this._mapRow(row));
            this._loaded = true;
            this._offline = false;
            this._writeCache();
            this._announce("refresh");
            return { ok: true, count: this._cache.length, truncated };
          } catch (err) {
            this._offline = true;
            if (this._cache.length === 0) this._cache = this._readCache().map((row) => this._mapRow(row));
            console.warn("[Store] Visit refresh failed; keeping cached visits:", err && err.message ? err.message : err);
            return { ok: false, reason: "offline", cached: this._cache.length };
          } finally {
            this._loading = null;
          }
        })();
        return this._loading;
      },
      _mapRow(row) {
        if (!row || typeof row !== "object") return row;
        return {
          ...row,
          id: row.id,
          repId: row.rep_id || row.repId,
          doctorId: row.doctor_id || row.doctorId,
          doctorName: row.doctor_name || row.doctorName,
          targetType: row.target_type || row.targetType || "doctor",
          lineId: row.line_id || row.lineId,
          areaId: row.area_id || row.areaId,
          date: row.visit_date ? String(row.visit_date).slice(0, 10) : row.date,
          time: row.visit_time || row.time,
          gpsStatus: row.gps_status || row.gpsStatus,
          deviceLat: row.device_lat !== undefined ? row.device_lat : row.deviceLat,
          deviceLng: row.device_lng !== undefined ? row.device_lng : row.deviceLng,
          distanceMeters: row.distance_meters !== undefined ? row.distance_meters : row.distanceMeters,
          doubleWithUserId: row.double_with_user_id || row.doubleWithUserId,
          doubleWithUserIds: Array.isArray(row.double_with_user_ids) ? row.double_with_user_ids : (row.doubleWithUserIds || []),
          planId: row.plan_id || row.planId || null,
          source: row.source || null,
          planStage: row.plan_stage || row.planStage || null,
          planApprovals: row.plan_approvals || row.planApprovals || {},
          planChain: Array.isArray(row.plan_chain) ? row.plan_chain : (Array.isArray(row.planChain) ? row.planChain : null),
          approvedBy: row.approved_by || row.approvedBy || null,
          giveawaySamples: Array.isArray(row.giveaway_samples) ? row.giveaway_samples.join(", ") : (row.giveaway_samples ?? row.giveawaySamples ?? ""),
          isOffline: Boolean(row.is_offline ?? row.isOffline),
          rescheduleHistory: Array.isArray(row.reschedule_history) ? row.reschedule_history : (row.rescheduleHistory || [])
        };
      },
      /** Server visits plus anything still waiting to be written, newest first. */
      getAll() {
        this._hydrateFromCache();
        if (!this._loaded && !this._loading && this._authToken()) {
          // First read on this device: kick off the load, the screens render what is cached meanwhile
          this.refresh();
        }
        const pending = this.getPending();
        const pendingIds = new Set(pending.map((v) => String(v && v.id)));
        const merged = [...pending, ...this._cache.filter((v) => v && !pendingIds.has(String(v.id)))];
        return merged.slice().sort((a, b) => {
          const da = String((a && (a.date || a.visit_date)) || "");
          const db = String((b && (b.date || b.visit_date)) || "");
          if (da === db) return 0;
          return da < db ? 1 : -1;
        });
      },
      /** Visits filtered by rep and inclusive date range, from the loaded set. */
      getScoped({ repId, from, to } = {}) {
        return this.getAll().filter((v) => {
          if (!v) return false;
          if (repId && String(v.repId || v.rep_id || "") !== String(repId)) return false;
          const day = String(v.date || v.visit_date || "").slice(0, 10);
          if (from && day && day < String(from)) return false;
          if (to && day && day > String(to)) return false;
          return true;
        });
      },
      /**
       * Only the rows this device has not managed to write yet. A row that already
       * reached the server is not pending, so a flush must not post it again: an
       * old copy coming back would overwrite whatever was saved since. A row the
       * server refused as stale is resolved, not pending: resending it would only
       * be refused again.
       */
      getUnsynced() {
        return this.getPending().filter((v) => {
          if (!v || !v.id) return false;
          if (v.syncedToCloud) return false;
          if (v.syncConflict) return false;
          // A row that carries a server stamp came from the server, whatever it says
          // about syncing: rows written before the flag existed have no syncedToCloud
          // at all, and re-posting the whole legacy list on the first reconnect is
          // exactly what that flag was meant to stop.
          if ((v.updated_at || v.serverUpdatedAt) && !v.pendingEdit) return false;
          return true;
        });
      },
      /**
       * Retries everything still queued on this device. Called when the network returns.
       * A row the server refused as stale is not a success and not a retry either: the
       * server kept a newer copy, so the row leaves the queue unsynced and the user is
       * told. Dropping it silently is how a rep's edit used to disappear.
       */
      async flush() {
        const pending = this.getUnsynced();
        if (pending.length === 0) return { ok: true, flushed: 0, remaining: 0, refused: [] };
        if (typeof window.syncVisitToCloud !== "function") return { ok: false, reason: "no-sync" };
        let flushed = 0;
        const still = [];
        const refused = [];
        for (const visit of pending) {
          const ok = await window.syncVisitToCloud("create", visit).catch(() => false);
          if (ok) {
            visit.syncedToCloud = true;
            delete visit.pendingEdit;
            visit.syncedAt = new Date().toISOString();
            flushed++;
          } else if (visit.syncConflict) {
            refused.push(visit);
          } else {
            still.push(visit);
          }
        }
        // Keep the failed rows plus anything queued while the sends above
        // were in flight; assigning `still` alone would erase the latter.
        const pendingIds = new Set(pending.map((v) => String(v.id)));
        const arrivedDuringFlush = (window.MASTER_DATA.visits || []).filter(
          (v) => v && !pendingIds.has(String(v.id)) && !v.syncedToCloud
        );
        window.MASTER_DATA.visits = [...still, ...arrivedDuringFlush];
        // Persist the pruned queue, or a reload resurrects flushed/conflicted rows.
        if (typeof window.saveDataToStorage === "function") {
          const prevSup = window._suppressCloudPush;
          window._suppressCloudPush = true;
          try { window.saveDataToStorage(); } catch (_) {}
          window._suppressCloudPush = prevSup;
        }
        if (refused.length > 0) {
          try {
            if (typeof window.showToast === "function") {
              window.showToast(
                `${refused.length} visit(s) could not be saved: someone else saved a newer copy first. The latest version has been loaded.`,
                "warning"
              );
            }
          } catch (e) {}
        }
        if (flushed > 0 || refused.length > 0) await this.refresh();
        return { ok: still.length === 0 && refused.length === 0, flushed, remaining: still.length, refused };
      },
      getById(id) {
        return this.getAll().find((v) => String(v.id) === String(id));
      },
      add(visitObj) {
        if (!window.MASTER_DATA.visits) window.MASTER_DATA.visits = [];
        window.MASTER_DATA.visits.unshift(visitObj);
        autoSave("visits", "create", visitObj);
        return visitObj;
      },
      update(visitId, updates) {
        const v = this.getById(visitId);
        if (!v) return null;
        Object.assign(v, updates);
        // An edit to a server row must enter the pending queue, or it lives
        // only in the cache and the next refresh overwrites it unsynced.
        if (!window.MASTER_DATA.visits) window.MASTER_DATA.visits = [];
        if (!window.MASTER_DATA.visits.some((x) => x && String(x.id) === String(v.id))) {
          v.pendingEdit = true;
          v.syncedToCloud = false;
          window.MASTER_DATA.visits.unshift(v);
        } else if (v.updated_at || v.serverUpdatedAt) {
          v.pendingEdit = true;
        }
        autoSave("visits", "update", v);
        return v;
      },
      delete(visitId) {
        const targetId = String(visitId);
        try {
          const q = JSON.parse(localStorage.getItem("pharma_visit_delete_queue") || "[]");
          if (!q.includes(targetId)) { q.push(targetId); localStorage.setItem("pharma_visit_delete_queue", JSON.stringify(q)); }
        } catch (_) {}
        window.MASTER_DATA.visits = (window.MASTER_DATA.visits || []).filter(
          (v) => v && String(v.id) !== targetId,
        );
        if (Array.isArray(this._cache)) {
          this._cache = this._cache.filter((v) => v && String(v.id) !== targetId);
          this._writeCache();
          this._announce("delete");
        }
        autoSave("visits", "delete", { id: visitId });
      },
    },

    // ==========================================
    // Section: Doctors Module
    // ==========================================
    doctors: {
      getAll() {
        const raw = window.MASTER_DATA.doctors || [];
        const sorter = window.sortBilingualByName || ((a, b) => {
          const nA = (a.name || a.nameAr || "").trim();
          const nB = (b.name || b.nameAr || "").trim();
          return nA.localeCompare(nB, ["en", "ar"], { numeric: true, sensitivity: "base" });
        });
        return raw.slice().sort(sorter);
      },
      getById(id) {
        return (window.MASTER_DATA.doctors || []).find((d) => d.id === id);
      },
      save(docObj) {
        if (!window.MASTER_DATA.doctors) window.MASTER_DATA.doctors = [];
        let matchedArea = null;
        if (docObj.areaId && store.areas) {
          matchedArea = store.areas.getById(docObj.areaId);
          if (matchedArea) {
            if (!docObj.repId && matchedArea.repId) docObj.repId = matchedArea.repId;
            if (matchedArea.name) docObj.area = matchedArea.name;
            if (matchedArea.lineId && !docObj.lineId) docObj.lineId = matchedArea.lineId;
          }
        }
        if ((docObj.repId || matchedArea) && (!docObj.dmId || !docObj.lmId)) {
          const { dmId, lmId } = resolveRepHierarchyChain(docObj.repId || null, matchedArea, docObj.lineId || null);
          if (!docObj.dmId && dmId) docObj.dmId = dmId;
          if (!docObj.lmId && lmId) docObj.lmId = lmId;
        }
        const docs = window.MASTER_DATA.doctors;
        const idx = docObj.id ? docs.findIndex((d) => d.id === docObj.id) : -1;
        let savedDoc;
        if (idx >= 0) {
          docs[idx] = { ...docs[idx], ...docObj };
          savedDoc = docs[idx];
        } else {
          savedDoc = docObj.id ? docObj : { ...docObj, id: nextStoreId("doc_") };
          docs.unshift(savedDoc);
        }
        autoSave("doctors", idx >= 0 ? "update" : "create", savedDoc);
        return savedDoc;
      },
      delete(docId) {
        window.MASTER_DATA.doctors = (window.MASTER_DATA.doctors || []).filter(
          (d) => d.id !== docId,
        );
        autoSave("doctors", "delete", { id: docId });
      },
    },

    // ==========================================
    // Section: Pharmacies Module
    // ==========================================
    pharmacies: {
      getAll() {
        const raw = window.MASTER_DATA.pharmacies || [];
        const sorter = window.sortBilingualByName || ((a, b) => {
          const nA = (a.name || a.nameAr || "").trim();
          const nB = (b.name || b.nameAr || "").trim();
          return nA.localeCompare(nB, ["en", "ar"], { numeric: true, sensitivity: "base" });
        });
        return raw.slice().sort(sorter);
      },
      getById(id) {
        return (window.MASTER_DATA.pharmacies || []).find((p) => p.id === id);
      },
      save(pharmObj) {
        if (!window.MASTER_DATA.pharmacies) window.MASTER_DATA.pharmacies = [];
        let matchedArea = null;
        if (pharmObj.areaId && store.areas) {
          matchedArea = store.areas.getById(pharmObj.areaId);
          if (matchedArea) {
            if (!pharmObj.repId && matchedArea.repId) pharmObj.repId = matchedArea.repId;
            if (matchedArea.name) pharmObj.area = matchedArea.name;
            if (matchedArea.lineId && !pharmObj.lineId) pharmObj.lineId = matchedArea.lineId;
          }
        }
        if ((pharmObj.repId || matchedArea) && (!pharmObj.dmId || !pharmObj.lmId)) {
          const { dmId, lmId } = resolveRepHierarchyChain(pharmObj.repId || null, matchedArea, pharmObj.lineId || null);
          if (!pharmObj.dmId && dmId) pharmObj.dmId = dmId;
          if (!pharmObj.lmId && lmId) pharmObj.lmId = lmId;
        }
        const pharms = window.MASTER_DATA.pharmacies;
        const idx = pharmObj.id ? pharms.findIndex((p) => p.id === pharmObj.id) : -1;
        let savedPharm;
        if (idx >= 0) {
          pharms[idx] = { ...pharms[idx], ...pharmObj };
          savedPharm = pharms[idx];
        } else {
          savedPharm = pharmObj.id ? pharmObj : { ...pharmObj, id: nextStoreId("pharm_") };
          pharms.unshift(savedPharm);
        }
        autoSave("pharmacies", idx >= 0 ? "update" : "create", savedPharm);
        return savedPharm;
      },
      delete(pharmId) {
        window.MASTER_DATA.pharmacies = (
          window.MASTER_DATA.pharmacies || []
        ).filter((p) => p.id !== pharmId);
        autoSave("pharmacies", "delete", { id: pharmId });
      },
    },

    // ==========================================
    // Section: Pharmacy Territory Overrides Module
    // Allows routing a pharmacy (identified by distributorId and pharmacyCode/pharmacyName)
    // to a custom territory, overriding raw distributor sheet brick text.
    // ==========================================
    pharmacyOverrides: {
      getAll() {
        return window.MASTER_DATA.pharmacyOverrides || [];
      },
      getById(id) {
        return (window.MASTER_DATA.pharmacyOverrides || []).find((o) => o.id === id);
      },
      _lineIdOf(override) {
        if (!override) return null;
        if (override.mode === "bulk" && override.lineId) return override.lineId;
        const areaId = override.areaId ||
          (Array.isArray(override.splits) && override.splits[0] ? override.splits[0].areaId : null);
        const area = areaId && store.areas ? store.areas.getById(areaId) : null;
        return (area && area.lineId) || override.lineId || null;
      },
      findDuplicate(overrideObj) {
        if (!overrideObj || !overrideObj.distributorId) return null;
        const targetDist = normalizeDistId(overrideObj.distributorId);
        const newLine = this._lineIdOf(overrideObj);
        return (window.MASTER_DATA.pharmacyOverrides || []).find((o) => {
          if (overrideObj.id && o.id === overrideObj.id) return false;
          if (normalizeDistId(o.distributorId) !== targetDist && o.distributorId !== overrideObj.distributorId) return false;
          if (!pharmacyIdentityMatches(o.pharmacyCode, o.pharmacyName, overrideObj.pharmacyCode, overrideObj.pharmacyName)) return false;
          const oldLine = this._lineIdOf(o);
          return !newLine || !oldLine || newLine === oldLine;
        }) || null;
      },
      findMatch(distributorId, pharmacyCode, pharmacyName, month = null, lineId = null) {
        if (!distributorId) return null;
        if (!normPharmacyCode(pharmacyCode) && !normArabicKey(pharmacyName)) return null;

        const targetDist = normalizeDistId(distributorId);

        return (window.MASTER_DATA.pharmacyOverrides || []).find((o) => {
          if (normalizeDistId(o.distributorId) !== targetDist && o.distributorId !== distributorId) return false;
          if (!pharmacyIdentityMatches(o.pharmacyCode, o.pharmacyName, pharmacyCode, pharmacyName)) return false;

          // If lineId is specified, ensure this override's target area matches this line
          if (lineId && o.areaId && store.areas) {
            const targetArea = store.areas.getById(o.areaId);
            if (targetArea && targetArea.lineId && targetArea.lineId !== lineId) {
              return false;
            }
          }

          // "All Bulk" overrides have no area; they are scoped to a product line instead
          if (!o.areaId && o.lineId && lineId && o.lineId !== lineId) return false;

          if (!month) return true;
          if (o.effectiveScope === "future_only") {
            if (!o.createdMonth) return false;
            return month >= o.createdMonth;
          }
          if (o.effectiveScope === "from_month" && o.effectiveFromMonth) {
            return month >= o.effectiveFromMonth;
          }
          return true; // all_history
        });
      },
      /**
       * Finds the override that applies to a concrete sales row. Same as findMatch,
       * but for "future_only" scope it also compares the row's import timestamp
       * (parsed from its id "dsale_<ts>_") with the override creation time.
       */
      findMatchForRow(row) {
        if (!row) return null;
        const month = row.month || (row.date ? String(row.date).slice(0, 7) : null);
        let lineId = row.lineId || null;
        if (!lineId && row.productId && store.productLines && store.productLines.findProductById) {
          const pm = store.productLines.findProductById(row.productId);
          if (pm && pm.line) lineId = pm.line.id;
        }
        const o = this.findMatch(row.distributorId, row.pharmacyCode, row.pharmacyName, month, lineId);
        if (!o) return null;
        if (o.effectiveScope === "future_only") {
          const m = /^dsale_(\d{10,})_/.exec(String(row.id || ""));
          const ts = m ? Number(m[1]) : NaN;
          const created = Date.parse(o.createdAt || "");
          if (!isNaN(ts) && !isNaN(created) && ts < created) return null;
        }
        return o;
      },
      save(overrideObj) {
        if (!window.MASTER_DATA.pharmacyOverrides) window.MASTER_DATA.pharmacyOverrides = [];
        let list = window.MASTER_DATA.pharmacyOverrides;
        // Same pharmacy + same line replaces the existing override instead
        // of coexisting with it (the first match used to win forever).
        const duplicate = this.findDuplicate(overrideObj);
        if (duplicate && !overrideObj.id) overrideObj = { ...overrideObj, id: duplicate.id };
        const idx = overrideObj.id ? list.findIndex((o) => o.id === overrideObj.id) : -1;
        const item = {
          ...overrideObj,
          id: overrideObj.id || nextStoreId("povr_"),
          updatedAt: getNowIso()
        };
        // Normalize mode-specific fields (missing mode = legacy single-area override)
        item.mode = item.mode === "split" || item.mode === "bulk" ? item.mode : "single";
        if (item.mode === "split") {
          item.splits = (Array.isArray(item.splits) ? item.splits : []).map((sp) => ({
            areaId: sp.areaId,
            percent: Number(sp.percent),
          }));
          item.areaId = item.splits.length ? item.splits[0].areaId : null;
        } else if (item.mode === "bulk") {
          item.areaId = null;
          delete item.splits;
        } else {
          delete item.splits;
        }
        if (idx >= 0) {
          list[idx] = item;
        } else {
          item.createdAt = item.createdAt || new Date().toISOString();
          list.unshift(item);
        }
        // Drop any other legacy duplicates of the same pharmacy+line.
        let extra = this.findDuplicate({ ...item, id: item.id });
        while (extra) {
          window.MASTER_DATA.pharmacyOverrides = window.MASTER_DATA.pharmacyOverrides.filter((o) => o.id !== extra.id);
          list = window.MASTER_DATA.pharmacyOverrides;
          extra = this.findDuplicate({ ...item, id: item.id });
        }
        autoSave("pharmacyOverrides", idx >= 0 ? "update" : "create", item);
        return item;
      },
      delete(id) {
        const item = this.getById(id);
        window.MASTER_DATA.pharmacyOverrides = (
          window.MASTER_DATA.pharmacyOverrides || []
        ).filter((o) => o.id !== id);
        autoSave("pharmacyOverrides", "delete", { id });
        return item;
      },
    },

    // ==========================================
    // Section: Account Location Requests Module (GPS Pinning & Relocation Workflow)
    // Allows Reps to pin clinic GPS on 1st visit or request relocation update,
    // pending DM / Admin approval.
    // ==========================================
    accountLocationRequests: {
      getAll() {
        if (!window.MASTER_DATA.accountLocationRequests) {
          window.MASTER_DATA.accountLocationRequests = [];
        }
        return window.MASTER_DATA.accountLocationRequests;
      },
      getPending() {
        return this.getAll().filter((r) => r.status && r.status !== "approved" && r.status !== "rejected");
      },
      getById(id) {
        return this.getAll().find((r) => r.id === id);
      },
      _resolveApproverId(item, status) {
        const allUsers = (store.users ? store.users.getAll() : (window.MASTER_DATA.users || []));
        const repUser = allUsers.find((u) => u.id === (item.repId || item.userId || item.requesterId));
        const active = (u) => u && String(u.status || "Active").toLowerCase() === "active";
        const ancestors = [];
        const seen = new Set();
        const queue = repUser ? [repUser] : [];
        while (queue.length > 0) {
          const current = queue.shift();
          for (const parentId of [current.managerId, current.dmId]) {
            if (!parentId || seen.has(String(parentId))) continue;
            seen.add(String(parentId));
            const parent = allUsers.find((u) => String(u.id) === String(parentId));
            if (parent) { ancestors.push(parent); queue.push(parent); }
          }
        }
        let recipient = null;
        if (status === "pending_dm" || status === "pending") {
          recipient = ancestors.find((u) => active(u) && normalizeRoleLocal(u.role) === "district_manager") || null;
        } else if (status === "pending_lm") {
          recipient = ancestors.find((u) => active(u) && normalizeRoleLocal(u.role) === "line_manager") || null;
        } else if (status === "pending_bu") {
          recipient = ancestors.find((u) => active(u) && normalizeRoleLocal(u.role) === "business_unit") || null;
          if (!recipient && repUser) {
            const repLines = typeof window.getUserLines === "function" ? window.getUserLines(repUser.id) : (Array.isArray(repUser.lineIds) && repUser.lineIds.length ? repUser.lineIds : (repUser.lineId ? [repUser.lineId] : []));
            recipient = allUsers.find((u) => {
              if (!active(u) || normalizeRoleLocal(u.role) !== "business_unit") return false;
              const uLines = typeof window.getUserLines === "function" ? window.getUserLines(u.id) : (Array.isArray(u.lineIds) && u.lineIds.length ? u.lineIds : (u.lineId ? [u.lineId] : []));
              return uLines.some((lid) => repLines.includes(lid));
            }) || null;
          }
        }
        if (!recipient) recipient = allUsers.find((u) => active(u) && normalizeRoleLocal(u.role) === "admin") || null;
        return recipient ? recipient.id : null;
      },
      submit(req) {
        if (!window.MASTER_DATA.accountLocationRequests) {
          window.MASTER_DATA.accountLocationRequests = [];
        }
        const wf = (store.companySettings && store.companySettings.get().approvalWorkflows && store.companySettings.get().approvalWorkflows.relocation) || {
          enabled: true,
          requireDm: true,
          requireLm: false,
          requireBu: false,
          requireGm: false,
          autoApproveWithinMeters: 50
        };

        const newLat = Number(req.newLat);
        const newLng = Number(req.newLng);
        if (!Number.isFinite(newLat) || !Number.isFinite(newLng) || newLat < -90 || newLat > 90 || newLng < -180 || newLng > 180 || (newLat === 0 && newLng === 0)) {
          console.warn("accountLocationRequests.submit: invalid coordinates", req.newLat, req.newLng);
          return null;
        }

        const allUsersLoc = (store.users ? store.users.getAll() : (window.MASTER_DATA.users || []));
        const repUserLoc = allUsersLoc.find((u) => u.id === req.repId);
        const repMgrLoc = repUserLoc && repUserLoc.managerId ? allUsersLoc.find((u) => u.id === repUserLoc.managerId) : null;
        const repDmLoc = repUserLoc && repUserLoc.dmId ? allUsersLoc.find((u) => u.id === repUserLoc.dmId) : null;
        const hasDmLoc = Boolean(
          (repMgrLoc && normalizeRoleLocal(repMgrLoc.role) === "district_manager" && String(repMgrLoc.status || "Active").toLowerCase() === "active") ||
          (repDmLoc && String(repDmLoc.status || "Active").toLowerCase() === "active")
        );

        // Chain from admin Settings with smart-skip of the requester's own step;
        // an empty chain waits on the admin, never auto-approves.
        const reqRoleLoc = repUserLoc ? normalizeRoleLocal(repUserLoc.role) : "";
        let chainLoc = [];
        if (wf.requireDm !== false) chainLoc.push("dm");
        if (wf.requireLm) chainLoc.push("lm");
        if (wf.requireBu) chainLoc.push("bu");
        if (reqRoleLoc === "district_manager") chainLoc = chainLoc.filter((s) => s !== "dm");
        else if (reqRoleLoc === "line_manager") chainLoc = chainLoc.filter((s) => s !== "dm" && s !== "lm");
        else if (reqRoleLoc === "business_unit") chainLoc = [];
        if (chainLoc[0] === "dm" && !hasDmLoc && chainLoc.includes("lm")) chainLoc = chainLoc.filter((s) => s !== "dm");
        let initialStatus = chainLoc.length ? `pending_${chainLoc[0]}` : "pending_admin";

        const distNum = (req.distanceMeters !== null && req.distanceMeters !== undefined && req.distanceMeters !== "")
          ? Number(req.distanceMeters)
          : NaN;
        if (Number.isFinite(distNum) && distNum >= 0 && wf.autoApproveWithinMeters > 0 && distNum <= wf.autoApproveWithinMeters) {
          initialStatus = "approved";
        }

        const nowIso = getNowIso();
        const oldLatNum = req.oldLat != null && req.oldLat !== "" ? Number(req.oldLat) : null;
        const oldLngNum = req.oldLng != null && req.oldLng !== "" ? Number(req.oldLng) : null;

        const item = {
          id: req.id || nextStoreId("locreq_"),
          targetId: req.targetId,
          targetType: req.targetType || "doctor",
          targetName: req.targetName,
          requestType: req.requestType || "initial_pin",
          newLat: newLat,
          newLng: newLng,
          oldLat: Number.isFinite(oldLatNum) ? oldLatNum : null,
          oldLng: Number.isFinite(oldLngNum) ? oldLngNum : null,
          distanceMeters: Number.isFinite(distNum) && distNum >= 0 ? Math.round(distNum) : null,
          reason: req.reason || "",
          newAddress: req.newAddress || "",
          repId: req.repId,
          repName: req.repName,
          status: initialStatus,
          submittedAt: nowIso,
          decisionAt: initialStatus === "approved" ? nowIso : null,
          decisionBy: initialStatus === "approved" ? "Auto-System" : null,
          decisionComment: initialStatus === "approved" ? "Auto-approved within radius threshold" : "",
          approvalChain: []
        };

        if (initialStatus === "approved") {
          this._applyCoordinates(item);
        }

        window.MASTER_DATA.accountLocationRequests.unshift(item);
        autoSave("accountLocationRequests", "create", item);

        if (typeof window.addWorkflowNotification === "function" && initialStatus !== "approved") {
          const recipientId = this._resolveApproverId(item, initialStatus);
          if (recipientId) {
            window.addWorkflowNotification({
              id: `notif_req_location_${item.id}_${initialStatus}_${recipientId}`,
              userId: recipientId,
              type: "location_pin_request",
              title: item.requestType === "relocation" ? "Clinic Relocation Request" : "Clinic Location Pin Request",
              message: `Rep ${item.repName} requested GPS pin for ${item.targetName}`,
              link: "activities.html#locations",
              icon: "📍",
              badgeClass: "bg-warning",
              actorName: item.repName,
              action: "pending_approval"
            });
          }
        }
        return item;
      },
      _applyCoordinates(item) {
        const targetType = item.targetType || item.accountType || "doctor";
        const targetId = item.targetId || item.accountId;
        const targetName = item.targetName || item.accountName || "";
        if (targetType === "doctor" && store.doctors) {
          const doc = store.doctors.getById(targetId);
          if (doc) {
            doc.lat = item.newLat;
            doc.lng = item.newLng;
            if (item.newAddress) {
              doc.address = item.newAddress;
              doc.clinicAddress = item.newAddress;
            }
            store.doctors.save(doc);
          }
        } else if (targetType === "hospital" && store.hospitals) {
          const hosp = store.hospitals.getById(targetId);
          if (hosp) {
            hosp.lat = item.newLat;
            hosp.lng = item.newLng;
            if (item.newAddress) hosp.address = item.newAddress;
            store.hospitals.save(hosp);
          }
        } else if (targetType === "pharmacy" && store.pharmacies) {
          const pharm = store.pharmacies.getById(targetId);
          if (pharm) {
            pharm.lat = item.newLat;
            pharm.lng = item.newLng;
            if (item.newAddress) pharm.address = item.newAddress;
            store.pharmacies.save(pharm);
          }
        }

        // Retroactively update past visits matching this approved target
        if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.visits)) {
          const calcDist = (lat1, lon1, lat2, lon2) => {
            if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
            const R = 6371e3;
            const rad = Math.PI / 180;
            const p1 = lat1 * rad;
            const p2 = lat2 * rad;
            const dp = (lat2 - lat1) * rad;
            const dl = (lon2 - lon1) * rad;
            const a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
            return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
          };
          const maxDist = (store.companySettings && store.companySettings.get().gpsMaxDistanceMeters) || 200;
          const targetNameNorm = targetName.trim().toLowerCase();

          const updatedVisits = [];
          window.MASTER_DATA.visits.forEach((v) => {
            const vDocName = (v.doctorName || "").trim().toLowerCase();
            const isMatch = (targetType === "doctor" && (v.doctorId === targetId || (!v.doctorId && targetNameNorm && vDocName === targetNameNorm))) ||
                            (targetType === "hospital" && (v.hospitalId === targetId || v.doctorId === targetId || (!v.hospitalId && !v.doctorId && targetNameNorm && (vDocName === targetNameNorm || (v.hospitalName && v.hospitalName.trim().toLowerCase() === targetNameNorm))))) ||
                            (targetType === "pharmacy" && (v.pharmacyId === targetId || v.doctorId === targetId || (!v.pharmacyId && !v.doctorId && targetNameNorm && (vDocName === targetNameNorm || (v.pharmacyName && v.pharmacyName.trim().toLowerCase() === targetNameNorm)))));

            if (isMatch) {
              v.targetLat = item.newLat;
              v.targetLng = item.newLng;
              if (v.deviceLat != null && v.deviceLng != null) {
                const dist = calcDist(v.deviceLat, v.deviceLng, item.newLat, item.newLng);
                v.distanceMeters = dist;
                v.gpsStatus = dist <= maxDist ? "in_range" : "out_of_range";
              }
              updatedVisits.push(v);
              if (typeof window.syncVisitToCloud === "function") {
                window.syncVisitToCloud("update", v);
              }
            }
          });

          if (updatedVisits.length > 0) {
            if (typeof window.saveDataToStorage === "function") {
              window.saveDataToStorage();
            }
            document.dispatchEvent(
              new CustomEvent("pharma:store:changed", {
                detail: { entity: "visits", action: "batchUpdate", payload: updatedVisits },
              }),
            );
          }
        }
      },
      _canDecide(actorUser, item) {
        if (!actorUser || !actorUser.role || !item) return false;
        const reqRepId = item.repId || item.requesterId || item.userId;
        if (actorUser.id && reqRepId && actorUser.id === reqRepId) return false;
        if (isRepUserLocal(actorUser)) return false;
        const role = normalizeRoleLocal(actorUser.role);
        if (role === "admin") return true;
        if (!["business_unit", "line_manager", "district_manager"].includes(role)) return false;

        const allU = (store.users ? store.users.getAll() : (window.MASTER_DATA.users || []));
        // Enforce reporting subtree (fail-closed with local fallback if global helper not loaded)
        if (reqRepId) {
          const inSubtree = typeof window.isUserInSubtree === "function"
            ? window.isUserInSubtree(reqRepId, actorUser.id)
            : _isUserInSubtreeLocal(reqRepId, actorUser.id, allU);
          if (!inSubtree) return false;
        }

        const wf = (store.companySettings && store.companySettings.get().approvalWorkflows && store.companySettings.get().approvalWorkflows.relocation) || {
          requireDm: true, requireLm: false, requireBu: false
        };
        const st = item.status || "pending_dm";
        if (st === "pending" || st === "pending_dm") {
          if (role === "district_manager") return true;
          const reqU = allU.find((u) => u.id === reqRepId);
          const reqMgr = reqU && reqU.managerId ? allU.find((u) => u.id === reqU.managerId) : null;
          const reqDm = reqU && reqU.dmId ? allU.find((u) => u.id === reqU.dmId) : null;
          const hasDm = Boolean(
            (reqMgr && normalizeRoleLocal(reqMgr.role) === "district_manager" && String(reqMgr.status || "Active").toLowerCase() === "active") ||
            (reqDm && String(reqDm.status || "Active").toLowerCase() === "active")
          );
          return (!wf.requireDm || !hasDm) && (role === "line_manager" || role === "business_unit");
        }
        if (st === "pending_lm") return role === "line_manager";
        if (st === "pending_bu") return role === "business_unit";
        return false;
      },
      advanceApproval(id, actorUser, comment = "") {
        const item = this.getById(id);
        if (!item || item.status === "approved" || item.status === "rejected") return null;
        if (!this._canDecide(actorUser, item)) return null;

        const nowIso = getNowIso();
        const role = normalizeRoleLocal(actorUser?.role);
        const wf = (store.companySettings && store.companySettings.get().approvalWorkflows && store.companySettings.get().approvalWorkflows.relocation) || {
          enabled: true,
          requireDm: true,
          requireLm: false,
          requireBu: false,
          requireGm: false
        };

        let nextStatus = null;
        if (role === "admin") {
          nextStatus = "approved";
        } else if (role === "business_unit" && item.status === "pending_bu") {
          nextStatus = "approved";
        } else if (role === "line_manager" && (item.status === "pending" || item.status === "pending_dm" || item.status === "pending_lm")) {
          nextStatus = wf.requireBu ? "pending_bu" : "approved";
        } else if (item.status === "pending" || item.status === "pending_dm") {
          if (wf.requireLm) {
            nextStatus = "pending_lm";
          } else if (wf.requireBu) {
            nextStatus = "pending_bu";
          } else {
            nextStatus = "approved";
          }
        } else if (item.status === "pending_lm") {
          if (wf.requireBu) {
            nextStatus = "pending_bu";
          } else {
            nextStatus = "approved";
          }
        } else if (item.status === "pending_bu") {
          nextStatus = "approved";
        } else {
          return null;
        }

        if (!item.approvalChain) item.approvalChain = [];
        item.approvalChain.push({
          actorId: actorUser?.id || "unknown",
          actorName: actorUser?.name || "Manager",
          actorRole: role,
          stage: item.status,
          decidedAt: nowIso,
          comment: comment || ""
        });

        item.status = nextStatus;
        item.decisionAt = nowIso;
        item.decisionBy = actorUser ? actorUser.name : "Manager";
        item.decisionComment = comment;

        if (item.status === "approved") {
          this._applyCoordinates(item);
          if (typeof window.addWorkflowNotification === "function" && item.repId) {
            window.addWorkflowNotification({
              userId: item.repId,
              type: "location_pin_approval",
              title: "Clinic Location Pin Approved",
              message: `Manager (${actorUser ? actorUser.name : "Manager"}) approved verified GPS location for ${item.targetName}.`,
              link: "visits.html",
              icon: "📍",
              badgeClass: "bg-success",
              actorName: actorUser ? actorUser.name : "Manager",
              action: "approved"
            });
          }
        }

        if (item.status !== "approved" && typeof window.addWorkflowNotification === "function") {
          const recipientId = this._resolveApproverId(item, item.status);
          if (recipientId && recipientId !== (actorUser && actorUser.id)) {
            window.addWorkflowNotification({
              id: `notif_req_location_${item.id}_${item.status}_${recipientId}`,
              userId: recipientId,
              type: "location_pin_request",
              title: item.requestType === "relocation" ? "Clinic Relocation Request" : "Clinic Location Pin Request",
              message: `${actorUser ? actorUser.name : "Manager"} approved a stage of the GPS pin request for ${item.targetName}, awaiting your approval.`,
              link: "activities.html#locations",
              icon: "📍",
              badgeClass: "bg-warning",
              actorName: actorUser ? actorUser.name : "Manager",
              action: "pending_approval"
            });
          }
        }

        autoSave("accountLocationRequests", "update", item);
        return item;
      },
      approve(id, actorUser, comment = "") {
        return this.advanceApproval(id, actorUser, comment);
      },
      reject(id, actorUser, comment = "") {
        const item = this.getById(id);
        if (!item || item.status === "approved" || item.status === "rejected") return null;
        if (!this._canDecide(actorUser, item)) return null;
        item.status = "rejected";
        item.decisionAt = getNowIso();
        item.decisionBy = actorUser ? actorUser.name : "Manager";
        item.decisionComment = comment;
        if (typeof window.addWorkflowNotification === "function" && item.repId) {
          window.addWorkflowNotification({
            userId: item.repId,
            type: "location_pin_rejection",
            title: "Clinic Location Pin Rejected",
            message: comment
              ? `Manager (${actorUser ? actorUser.name : "Manager"}) rejected GPS pin for ${item.targetName}: ${comment}`
              : `Manager (${actorUser ? actorUser.name : "Manager"}) rejected GPS pin request for ${item.targetName}.`,
            note: comment || null,
            link: "visits.html",
            icon: "📍",
            badgeClass: "bg-danger",
            actorName: actorUser ? actorUser.name : "Manager",
            action: "rejected"
          });
        }
        autoSave("accountLocationRequests", "update", item);
        return item;
      }
    },

    // ==========================================
    // Section: Hospitals Module
    // ==========================================
    hospitals: {
      getAll() {
        return window.MASTER_DATA.hospitals || [];
      },
      getById(id) {
        return (window.MASTER_DATA.hospitals || []).find((h) => h.id === id);
      },
      save(hospObj) {
        if (!window.MASTER_DATA.hospitals) window.MASTER_DATA.hospitals = [];
        let matchedArea = null;
        if (hospObj.areaId && store.areas) {
          matchedArea = store.areas.getById(hospObj.areaId);
          if (matchedArea) {
            if (!hospObj.repId && matchedArea.repId) hospObj.repId = matchedArea.repId;
            if (matchedArea.name) hospObj.area = matchedArea.name;
            if (matchedArea.lineId && !hospObj.lineId) hospObj.lineId = matchedArea.lineId;
          }
        }
        if ((hospObj.repId || matchedArea) && (!hospObj.dmId || !hospObj.lmId)) {
          const { dmId, lmId } = resolveRepHierarchyChain(hospObj.repId || null, matchedArea, hospObj.lineId || null);
          if (!hospObj.dmId && dmId) hospObj.dmId = dmId;
          if (!hospObj.lmId && lmId) hospObj.lmId = lmId;
        }
        const hosps = window.MASTER_DATA.hospitals;
        const idx = hospObj.id ? hosps.findIndex((h) => h.id === hospObj.id) : -1;
        let savedHosp;
        if (idx >= 0) {
          hosps[idx] = { ...hosps[idx], ...hospObj };
          savedHosp = hosps[idx];
        } else {
          savedHosp = hospObj.id ? hospObj : { ...hospObj, id: nextStoreId("hosp_") };
          hosps.unshift(savedHosp);
        }
        autoSave("hospitals", idx >= 0 ? "update" : "create", savedHosp);
        return savedHosp;
      },
      delete(hospId) {
        window.MASTER_DATA.hospitals = (
          window.MASTER_DATA.hospitals || []
        ).filter((h) => h.id !== hospId);
        autoSave("hospitals", "delete", { id: hospId });
      },
    },

    // ==========================================
    // Section: Product Lines Module
    // ==========================================
    productLines: {
      getAll() {
        return window.MASTER_DATA.productLines || [];
      },
      getById(id) {
        return (window.MASTER_DATA.productLines || []).find((l) => l.id === id);
      },
      findProductById(productId) {
        if (!productId) return null;
        const lines = this.getAll();
        for (const line of lines) {
          if (!Array.isArray(line.products)) continue;
          const prod = line.products.find((p) => p.id === productId);
          if (prod) return { line, product: prod };
        }
        return null;
      },
      /**
       * Records that `rawText` from `distributorId`'s sheets refers to
       * this specific product (e.g. "CHOLEROSE PLUS 10/20MG" from Ibn
       * Sina -> a real product in the Cardio line). Matching is
       * case/whitespace-insensitive but exact otherwise.
       */
      addProductAlias(lineId, productId, distributorId, rawText) {
        const line = this.getById(lineId);
        if (!line || !Array.isArray(line.products) || !rawText) return;
        const prod = line.products.find((p) => p.id === productId);
        if (!prod) return;
        const normalized = normArabicKey(rawText);
        const targetDist = normalizeDistId(distributorId);
        // Linking moves the alias: the same distributor text cannot stay
        // mapped to the old product too (same rule as area aliases).
        (window.MASTER_DATA.productLines || []).forEach((otherLine) => {
          (Array.isArray(otherLine.products) ? otherLine.products : []).forEach((otherProd) => {
            if (otherProd === prod || !Array.isArray(otherProd.aliases)) return;
            otherProd.aliases = otherProd.aliases.filter(
              (al) => !((normalizeDistId(al.distributorId) === targetDist || al.distributorId === distributorId) &&
                normArabicKey(al.rawText) === normalized),
            );
          });
        });
        if (!Array.isArray(prod.aliases)) prod.aliases = [];
        const exists = prod.aliases.some(
          (al) =>
            (normalizeDistId(al.distributorId) === targetDist || al.distributorId === distributorId) &&
            normArabicKey(al.rawText) === normalized,
        );
        if (!exists) {
          prod.aliases.push({ distributorId: targetDist, rawText: String(rawText).trim() });
        }
        autoSave("productLines", "addProductAlias", { lineId, productId, distributorId: targetDist, rawText });
      },
      /**
       * Removes a product alias mapping and unassigns sales rows matched with it.
       */
      removeProductAlias(lineId, productId, distributorId, rawText) {
        const line = this.getById(lineId);
        if (!line || !Array.isArray(line.products) || !rawText) return false;
        const prod = line.products.find((p) => p.id === productId);
        if (!prod || !Array.isArray(prod.aliases)) return false;
        const normalized = String(rawText).trim().toLowerCase();
        const targetDist = normalizeDistId(distributorId);
        const initialLen = prod.aliases.length;
        prod.aliases = prod.aliases.filter(
          (al) =>
            !((normalizeDistId(al.distributorId) === targetDist || al.distributorId === distributorId) && String(al.rawText).trim().toLowerCase() === normalized)
        );
        const removed = prod.aliases.length < initialLen;
        if (removed) {
          if (store.distributorSales && typeof store.distributorSales.unmatchProductAliasRows === "function") {
            store.distributorSales.unmatchProductAliasRows(distributorId, rawText);
          }
          autoSave("productLines", "removeProductAlias", { lineId, productId, distributorId: targetDist, rawText });
        }
        return removed;
      },
      /**
       * Returns all active mapped product aliases across all lines.
       */
      getAllProductAliases() {
        const result = [];
        (window.MASTER_DATA.productLines || []).forEach((line) => {
          if (Array.isArray(line.products)) {
            line.products.forEach((prod) => {
              if (Array.isArray(prod.aliases)) {
                prod.aliases.forEach((al) => {
                  result.push({
                    lineId: line.id,
                    lineName: line.name,
                    productId: prod.id,
                    productName: prod.name,
                    distributorId: al.distributorId,
                    rawText: al.rawText,
                  });
                });
              }
            });
          }
        });
        return result;
      },
      /**
       * Finds the { line, product } pair (if any) whose product alias
       * list has this exact raw text for this distributor.
       */
      findProductByAlias(distributorId, rawText) {
        if (!rawText) return null;
        const normalized = normArabicKey(rawText);
        const legacyDistMap = { dist1: "dist_1790626000001", dist2: "dist_1790626000002", dist3: "dist_1790626000003" };
        const targetDist = legacyDistMap[distributorId] || distributorId;
        const lines = window.MASTER_DATA.productLines || [];
        for (const line of lines) {
          if (!Array.isArray(line.products)) continue;
          const prod = line.products.find(
            (p) =>
              Array.isArray(p.aliases) &&
              p.aliases.some(
                (al) => {
                  const alDist = legacyDistMap[al.distributorId] || al.distributorId;
                  return (
                    (alDist === targetDist || al.distributorId === distributorId) &&
                    normArabicKey(al.rawText) === normalized
                  );
                },
              ),
          );
          if (prod) return { line, product: prod };
        }
        return null;
      },
      save(lineObj) {
        if (!window.MASTER_DATA.productLines) window.MASTER_DATA.productLines = [];
        const lines = window.MASTER_DATA.productLines;
        const idx = lineObj.id ? lines.findIndex((l) => l.id === lineObj.id) : -1;
        let savedLine;
        if (idx >= 0) {
          lines[idx] = { ...lines[idx], ...lineObj };
          savedLine = lines[idx];
        } else {
          savedLine = lineObj.id ? lineObj : { ...lineObj, id: nextStoreId("line_") };
          lines.push(savedLine);
        }
        autoSave("productLines", idx >= 0 ? "update" : "create", savedLine);
        return savedLine;
      },
      delete(lineId) {
        window.MASTER_DATA.productLines = (
          window.MASTER_DATA.productLines || []
        ).filter((l) => l.id !== lineId);
        autoSave("productLines", "delete", { id: lineId });
      },
    },

    get lines() {
      return this.productLines;
    },

    // ==========================================
    // Section: Bulk Weights Module (Brick Weight % per Product per Area)
    // Stores the weight percentage each brick/area receives from surplus
    // (Ceiling/Bulk) sales. Each record maps a (productId, areaId) pair
    // to a weight %. Used by distributorSales.applyCutPointAndBulk().
    // ==========================================
    bulkWeights: {
      getAll() {
        return window.MASTER_DATA.bulkWeights || [];
      },
      getByProduct(productId) {
        return this.getAll().filter((w) => w.productId === productId);
      },
      getByArea(areaId) {
        return this.getAll().filter((w) => w.areaId === areaId);
      },
      find(productId, areaId) {
        return this.getAll().find(
          (w) => w.productId === productId && w.areaId === areaId,
        );
      },
      save(weightObj) {
        if (!window.MASTER_DATA.bulkWeights) window.MASTER_DATA.bulkWeights = [];
        const weights = window.MASTER_DATA.bulkWeights;
        const idx = weightObj.id ? weights.findIndex((w) => w.id === weightObj.id) : -1;
        let savedWeight;
        if (idx >= 0) {
          weights[idx] = { ...weights[idx], ...weightObj };
          savedWeight = weights[idx];
        } else {
          savedWeight = weightObj.id ? weightObj : { ...weightObj, id: nextStoreId("bw_") };
          weights.push(savedWeight);
        }
        autoSave("bulkWeights", idx >= 0 ? "update" : "create", savedWeight);
        return savedWeight;
      },
      saveAll(productId, entries) {
        // entries = [{ areaId, weight, lineId }]
        if (!window.MASTER_DATA.bulkWeights) window.MASTER_DATA.bulkWeights = [];
        // Remove existing weights for this product
        window.MASTER_DATA.bulkWeights = window.MASTER_DATA.bulkWeights.filter(
          (w) => w.productId !== productId,
        );
        // Add new weights
        entries.forEach((e) => {
          if (e.weight > 0) {
            window.MASTER_DATA.bulkWeights.push({
              id: nextStoreId("bw_"),
              productId: productId,
              areaId: e.areaId,
              weight: parseFloat(e.weight) || 0,
              lineId: e.lineId || null,
            });
          }
        });
        autoSave("bulkWeights", "saveAll", { productId, count: entries.length });
      },
      delete(id) {
        if (!window.MASTER_DATA.bulkWeights) return false;
        const before = window.MASTER_DATA.bulkWeights.length;
        window.MASTER_DATA.bulkWeights = window.MASTER_DATA.bulkWeights.filter((w) => w.id !== id);
        const changed = window.MASTER_DATA.bulkWeights.length !== before;
        if (changed) autoSave("bulkWeights", "delete", { id });
        return changed;
      },
    },

    // ==========================================
    // Section: Specialties Module
    // ==========================================
    specialties: {
      getAll() {
        return window.MASTER_DATA.specialties || [];
      },
      getById(id) {
        return (window.MASTER_DATA.specialties || []).find((s) => s.id === id);
      },
      save(specObj) {
        if (!window.MASTER_DATA.specialties) window.MASTER_DATA.specialties = [];
        const specs = window.MASTER_DATA.specialties;
        const idx = specObj.id ? specs.findIndex((s) => s.id === specObj.id) : -1;
        let savedSpec;
        if (idx >= 0) {
          specs[idx] = { ...specs[idx], ...specObj };
          savedSpec = specs[idx];
        } else {
          savedSpec = specObj.id ? specObj : { ...specObj, id: nextStoreId("spec_") };
          specs.push(savedSpec);
        }
        autoSave("specialties", idx >= 0 ? "update" : "create", savedSpec);
        return savedSpec;
      },
      delete(id) {
        window.MASTER_DATA.specialties = (
          window.MASTER_DATA.specialties || []
        ).filter((s) => s.id !== id);
        autoSave("specialties", "delete", { id });
      },
    },

    getDoctorCallTarget(doc) {
      if (typeof window.getDoctorCallTarget === "function") {
        return window.getDoctorCallTarget(doc);
      }
      return (doc && doc.class === "A") ? 4 : 3;
    },

    // ==========================================
    // Section: Distributors Module
    // (e.g. "Ibn Sina", "Tender Ibn Sina", "Overseas" -- Commercial and
    // Tender channels are separate distributor records, matching how the
    // real CRM lists them, distinguished by the `type` field below.)
    // ==========================================
    distributors: {
      getAll() {
        return window.MASTER_DATA.distributors || [];
      },
      resolve(id) {
        if (!id) return null;
        const legacyDistMap = { dist1: "dist_1790626000001", dist2: "dist_1790626000002", dist3: "dist_1790626000003" };
        const resolvedId = legacyDistMap[id] || id;
        return (
          (window.MASTER_DATA.distributors || []).find(
            (d) => d.id === resolvedId || d.id === id,
          ) || null
        );
      },
      getName(id) {
        if (!id) return "";
        const d = this.resolve(id);
        return d ? d.name : id;
      },
      getById(id) {
        return this.resolve(id);
      },
      /**
       * "commercial" or "tender". Defaults to "commercial" for older
       * records saved before this field existed.
       */
      getType(id) {
        const d = this.getById(id);
        return d && d.type === "tender" ? "tender" : "commercial";
      },
      save(distObj) {
        if (!window.MASTER_DATA.distributors) window.MASTER_DATA.distributors = [];
        const dists = window.MASTER_DATA.distributors;
        const idx = distObj.id ? dists.findIndex((d) => d.id === distObj.id) : -1;
        let savedDist;
        if (idx >= 0) {
          dists[idx] = { ...dists[idx], ...distObj };
          savedDist = dists[idx];
        } else {
          savedDist = distObj.id ? distObj : { ...distObj, id: nextStoreId("dist_") };
          dists.push(savedDist);
        }
        autoSave("distributors", idx >= 0 ? "update" : "create", savedDist);
        return savedDist;
      },
      // Marco, 2026-12-30: a distributor with sales cannot be deleted
      // (it would rewrite past Achievements). Re-uploading a corrected
      // sheet replaces by distributor+month instead. The server enforces
      // the same against the sales ledger.
      hasSales(distId) {
        const targetDist = normalizeDistId(distId);
        const sameDist = (id) => normalizeDistId(id) === targetDist || id === distId;
        return (window.MASTER_DATA.distributorSales || []).some((r) => r && sameDist(r.distributorId))
          || (window.MASTER_DATA.importBatches || []).some((b) => b && sameDist(b.distributorId));
      },
      delete(distId) {
        if (this.hasSales(distId)) return false;
        window.MASTER_DATA.distributors = (
          window.MASTER_DATA.distributors || []
        ).filter((d) => d.id !== distId);
        autoSave("distributors", "delete", { id: distId });
        return true;
      },
    },

    // ==========================================
    // Section: Targets Module
    // One manually-set target per (repId, productId, month), entered by
    // an Admin against an individual rep. There is no separate target
    // stored for DM/LM/BU -- their "target" for a product/month is just
    // the sum of their team's rep-level targets, which falls out
    // naturally from summing rows in the Sales report once every rep's
    // target is represented there (see sales-report.js's phantom-row
    // logic for targets with no matching sales yet).
    // ==========================================
    targets: {
      getAll() {
        return window.MASTER_DATA.targets || [];
      },
      getById(id) {
        return this.getAll().find((t) => t.id === id);
      },
      find(areaOrRepId, productId, month) {
        return this.getAll().find(
          (t) =>
            (t.areaId === areaOrRepId || t.repId === areaOrRepId) &&
            t.productId === productId &&
            t.month === month,
        );
      },
      findByArea(areaId, productId, month) {
        return this.getAll().find(
          (t) => t.areaId === areaId && t.productId === productId && t.month === month,
        );
      },
      getByArea(areaId) {
        return this.getAll().filter((t) => t.areaId === areaId);
      },
      getValue(areaOrRepId, productId, month) {
        const t = this.find(areaOrRepId, productId, month);
        return t ? parseFloat(t.target) || 0 : 0;
      },
      /**
       * Upserts by (areaId, productId, month) -- saving a target for a
       * combination that already has one updates it in place rather than
       * creating a duplicate row. Supports legacy repId resolution.
       */
      save(targetObj) {
        if (!window.MASTER_DATA.targets) window.MASTER_DATA.targets = [];
        const list = window.MASTER_DATA.targets;

        // Auto-resolve repId from area if areaId provided
        if (targetObj.areaId && targetObj.repId === undefined && window.MASTER_DATA.areas) {
          const matchedArea = window.MASTER_DATA.areas.find((a) => a.id === targetObj.areaId);
          if (matchedArea) {
            targetObj.repId = matchedArea.repId || null;
          }
        } else if (targetObj.repId && !targetObj.areaId && window.MASTER_DATA.areas) {
          const matchedArea = window.MASTER_DATA.areas.find((a) => a.repId === targetObj.repId);
          if (matchedArea) {
            targetObj.areaId = matchedArea.id;
          }
        }

        const byIdIdx = targetObj.id ? list.findIndex((t) => t.id === targetObj.id) : -1;
        const compositeMatchIdx = list.findIndex(
          (t) =>
            (targetObj.areaId && t.areaId === targetObj.areaId && t.productId === targetObj.productId && t.month === targetObj.month) ||
            (!targetObj.areaId && t.repId === targetObj.repId && t.productId === targetObj.productId && t.month === targetObj.month),
        );

        let idx = -1;
        if (byIdIdx >= 0) {
          // If editing an existing record into a slot already owned by a different target id, refuse silent corruption
          if (compositeMatchIdx >= 0 && compositeMatchIdx !== byIdIdx) {
            return list[compositeMatchIdx];
          }
          idx = byIdIdx;
        } else {
          idx = compositeMatchIdx;
        }

        let savedTarget;
        if (idx >= 0) {
          list[idx] = { ...list[idx], ...targetObj, id: list[idx].id };
          savedTarget = list[idx];
        } else {
          savedTarget = { ...targetObj, id: targetObj.id || nextStoreId("target_") };
          list.push(savedTarget);
        }
        autoSave("targets", idx >= 0 ? "update" : "create", savedTarget);
        return savedTarget;
      },
      delete(id) {
        window.MASTER_DATA.targets = (window.MASTER_DATA.targets || []).filter((t) => t.id !== id);
        autoSave("targets", "delete", { id });
      },
    },

    // ==========================================
    // Section: Import Batches Module
    // One record per (distributorId, month) upload -- lets the upload
    // flow detect "you already uploaded this distributor's data for this
    // month" and offer to replace it instead of silently double-counting.
    // ==========================================
    importBatches: {
      getAll() {
        return window.MASTER_DATA.importBatches || [];
      },
      getById(id) {
        return this.getAll().find((b) => b.id === id);
      },
      findAll(distributorId, month) {
        const targetDist = normalizeDistId(distributorId);
        return this.getAll().filter(
          (b) => (normalizeDistId(b.distributorId) === targetDist || b.distributorId === distributorId) && b.month === month,
        );
      },
      find(distributorId, month, fileName = null) {
        if (fileName) {
          return this.getAll().find(
            (b) => b.distributorId === distributorId && b.month === month && b.fileName === fileName,
          );
        }
        return this.getAll().find(
          (b) => b.distributorId === distributorId && b.month === month,
        );
      },
      save(batchObj) {
        if (!window.MASTER_DATA.importBatches) window.MASTER_DATA.importBatches = [];
        const list = window.MASTER_DATA.importBatches;
        const idx = batchObj.id ? list.findIndex((b) => b.id === batchObj.id) : -1;
        let savedBatch;
        if (idx >= 0) {
          list[idx] = { ...list[idx], ...batchObj };
          savedBatch = list[idx];
        } else {
          savedBatch = { ...batchObj, id: batchObj.id || nextStoreId("batch_") };
          list.push(savedBatch);
        }
        autoSave("importBatches", idx >= 0 ? "update" : "create", savedBatch);
        return savedBatch;
      },
      delete(id) {
        window.MASTER_DATA.importBatches = (window.MASTER_DATA.importBatches || []).filter(
          (b) => b.id !== id,
        );
        autoSave("importBatches", "delete", { id });
      },
    },

    // ==========================================
    // Section: Distributor Sales Module (pharmacy-level raw imports)
    // Each row = one pharmacy + one product + one value (+ optional
    // quantity), straight from a distributor's sheet via that
    // distributor's saved columnMap. Returns/credit notes are kept as
    // negative `value` rows (not dropped), so summing a set of rows
    // nets them out automatically. Rows start unassigned (repId/areaId
    // null); applyAreaMatching() below fills those in once an alias
    // exists for their (distributorId, areaRaw) pair via
    // areas.addAlias(). This table is still separate from the rep-based
    // Sales report (REPORTS_DATA.sales / MASTER_DATA.sales) -- matching a
    // row to a rep doesn't yet make it appear there.
    // ==========================================
    distributorSales: {
      getAll() {
        const sales = window.MASTER_DATA.distributorSales || [];
        const legacyDistMap = { dist1: "dist_1790626000001", dist2: "dist_1790626000002", dist3: "dist_1790626000003" };
        let hasLegacy = false;
        sales.forEach((s) => {
          if (s && s.distributorId && legacyDistMap[s.distributorId]) {
            s.distributorId = legacyDistMap[s.distributorId];
            hasLegacy = true;
          }
        });
        if (hasLegacy) {
          try {
            localStorage.setItem("pharma_sales_data", JSON.stringify(sales));
          } catch (e) {}
        }
        return sales;
      },
      getByDistributor(distributorId) {
        const legacyDistMap = { dist1: "dist_1790626000001", dist2: "dist_1790626000002", dist3: "dist_1790626000003" };
        const targetId = legacyDistMap[distributorId] || distributorId;
        return this.getAll().filter((s) => {
          const sDistId = legacyDistMap[s.distributorId] || s.distributorId;
          return sDistId === targetId || s.distributorId === distributorId;
        });
      },
      getUnassigned() {
        return this.getAll().filter((s) => !s.repId);
      },
      /**
       * Removes every row tagged with this batchId -- used when the admin
       * chooses to replace a previous upload for the same
       * distributor+month instead of adding to it.
       */
      deleteByBatch(batchId) {
        const before = this.getAll().length;
        window.MASTER_DATA.distributorSales = this.getAll().filter(
          (s) => s.batchId !== batchId,
        );
        this.applyCutPointAndBulk(false);
        autoSave("distributorSales", "deleteByBatch", { batchId });
        return before - this.getAll().length;
      },
      addBatch(rows) {
        if (!window.MASTER_DATA.distributorSales) window.MASTER_DATA.distributorSales = [];
        window.MASTER_DATA.distributorSales.push(...rows);
        this.applyProductMatching(false);
        this.applyAreaMatching(false, false);
        // Apply Bulk/Ceiling distribution after matching (saved cleanly via importBatch autoSave below)
        this.applyCutPointAndBulk(false);
        autoSave("distributorSales", "importBatch", { count: rows.length });
      },
      /**
       * Distinct (distributorId, areaRaw) pairs among still-unassigned
       * rows that have no alias yet -- these need an admin to pick the
       * real Area for them once, via areas.addAlias().
       */
      getPendingAreaTexts() {
        // Mirror applyAreaMatching exactly: matching is line-scoped and
        // gated on the product being matched to a line. A text resolved
        // only for another line is still pending for this row's line --
        // hiding it left stuck rows invisible. With no line yet, any-line
        // resolution counts (the row is pending product, not pending area).
        const rows = this.getAll().filter(
          (s) => s.salesType !== "bulk" && !s.splitParentId && !s.repId && !s.areaId && s.areaRaw,
        );
        const seen = {};
        const pending = [];
        const resolvedCache = new Map();
        rows.forEach((row) => {
          let rowLineId = row.lineId || null;
          if (!rowLineId && row.productId && store.productLines.findProductById) {
            const pm = store.productLines.findProductById(row.productId);
            if (pm && pm.line) rowLineId = pm.line.id;
          }
          const normKey = normArabicKey(row.areaRaw);
          const cacheKey = row.distributorId + "||" + (rowLineId || "") + "||" + normKey + "||" + normPharmacyCode(row.pharmacyCode) + "||" + normArabicKey(row.pharmacyName);
          let isResolved = resolvedCache.get(cacheKey);
          if (isResolved === undefined) {
            const override = store.pharmacyOverrides && typeof store.pharmacyOverrides.findMatchForRow === "function"
              ? store.pharmacyOverrides.findMatchForRow(row) : null;
            const overrideArea = override && override.areaId && store.areas ? store.areas.getById(override.areaId) : null;
            isResolved = Boolean(
              (overrideArea && (!rowLineId || !overrideArea.lineId || overrideArea.lineId === rowLineId)) ||
              (rowLineId
                ? store.areas.findByAliasTextForLine(row.distributorId, row.areaRaw, rowLineId) ||
                  (typeof store.areas.findByBrickNameForLine === "function" && store.areas.findByBrickNameForLine(row.areaRaw, rowLineId)) ||
                  (typeof store.areas.findByNameOrCode === "function" && store.areas.findByNameOrCode(row.areaRaw, rowLineId))
                : store.areas.findByAliasText(row.distributorId, row.areaRaw) ||
                  (typeof store.areas.findByBrickName === "function" && store.areas.findByBrickName(row.areaRaw)) ||
                  (typeof store.areas.findByNameOrCode === "function" && store.areas.findByNameOrCode(row.areaRaw)))
            );
            resolvedCache.set(cacheKey, isResolved);
          }
          if (isResolved) return;
          const entryKey = row.distributorId + "||" + normKey;
          if (seen[entryKey]) {
            seen[entryKey].count++;
            return;
          }
          const entry = { distributorId: row.distributorId, areaRaw: row.areaRaw, count: 1 };
          seen[entryKey] = entry;
          pending.push(entry);
        });
        return pending;
      },
      /**
       * Attributes every still-unassigned row to a rep wherever its
       * (distributorId, areaRaw) now has a matching alias -- filling in
       * areaId, repId, and (via the rep's own manager chain) dmId/lmId.
       *
       * LINE-AWARE & PHARMACY-OVERRIDE MATCHING:
       * 1. High-priority: Checks store.pharmacyOverrides to see if this specific pharmacy
       *    (by code/name) has a custom territory override assigned for this distributor and month.
       * 2. Secondary: If no pharmacy override matched, falls back to raw area text alias matching
       *    (scoped to line if lineId is known).
       */
      applyAreaMatching(forceAll = false, shouldAutoSave = true) {
        const rows = this.getAll().filter(
          (s) => s.salesType !== "bulk" && !s.splitParentId && (forceAll || !s.areaId || !s.repId) && (s.areaRaw || s.pharmacyCode || s.pharmacyName)
        );
        let matchedCount = 0;
        let cleanedCount = 0;

        // Per-invocation O(1) caches for 50k+ row sheets
        const areaByIdCache = new Map((window.MASTER_DATA.areas || []).map((a) => [a.id, a]));
        const productLineCache = new Map();
        const areaTextCache = new Map();
        const chainCache = new Map();
        const hasOverrides = Boolean(
          store.pharmacyOverrides &&
          typeof store.pharmacyOverrides.getAll === "function" &&
          store.pharmacyOverrides.getAll().length > 0
        );

        rows.forEach((row) => {
          let area = null;
          const rowMonth = row.month || (row.date ? String(row.date).slice(0, 7) : null);

          // Synchronize row.lineId with product if productId is present
          if (row.productId) {
            let cachedLineId = productLineCache.get(row.productId);
            if (cachedLineId === undefined) {
              const pMatch = store.productLines.findProductById(row.productId);
              cachedLineId = (pMatch && pMatch.line) ? pMatch.line.id : null;
              productLineCache.set(row.productId, cachedLineId);
            }
            if (cachedLineId) {
              row.lineId = cachedLineId;
            }
          }
          const rowLineId = row.lineId || null;

          // 1. High-priority check for pharmacy override (line-aware & future_only timestamp-aware)
          if (hasOverrides) {
            const override = typeof store.pharmacyOverrides.findMatchForRow === "function"
              ? store.pharmacyOverrides.findMatchForRow(row)
              : store.pharmacyOverrides.findMatch(
                  row.distributorId,
                  row.pharmacyCode,
                  row.pharmacyName,
                  rowMonth,
                  rowLineId
                );
            if (override && override.areaId) {
              const candArea = areaByIdCache.get(override.areaId) || store.areas.getById(override.areaId);
              if (candArea && (!rowLineId || candArea.lineId === rowLineId)) {
                area = candArea;
              }
            }
          }

          // Do not attribute generic area/rep aliases before the product is matched to a Sales Line
          if (!area && !rowLineId) return;

          // 2, 2b, 2c: Territory text matching (cached per distributor + line + normalized areaRaw)
          if (!area && row.areaRaw) {
            const textKey = `${row.distributorId}||${rowLineId || ""}||${normArabicKey(row.areaRaw)}`;
            if (areaTextCache.has(textKey)) {
              area = areaTextCache.get(textKey);
            } else {
              let resolved = null;
              if (rowLineId) {
                resolved = store.areas.findByAliasTextForLine(row.distributorId, row.areaRaw, rowLineId);
              } else {
                resolved = store.areas.findByAliasText(row.distributorId, row.areaRaw);
              }
              if (!resolved && typeof store.areas.findByBrickNameForLine === "function") {
                if (rowLineId) {
                  resolved = store.areas.findByBrickNameForLine(row.areaRaw, rowLineId);
                } else {
                  resolved = store.areas.findByBrickName(row.areaRaw);
                }
              }
              if (!resolved && typeof store.areas.findByNameOrCode === "function") {
                resolved = store.areas.findByNameOrCode(row.areaRaw, rowLineId);
              }
              areaTextCache.set(textKey, resolved || null);
              area = resolved || null;
            }
          }

          // 3. Fallback: If row already has areaId, verify line match
          if (!area && row.areaId) {
            const candArea = areaByIdCache.get(row.areaId) || store.areas.getById(row.areaId);
            if (candArea && (!rowLineId || candArea.lineId === rowLineId)) {
              area = candArea;
            }
          }

          if (!area) {
            // Clean up any historical mismatch where row was assigned to an area of a different line
            if (row.areaId && rowLineId) {
              const prevArea = areaByIdCache.get(row.areaId) || store.areas.getById(row.areaId);
              if (prevArea && prevArea.lineId && prevArea.lineId !== rowLineId) {
                row.areaId = null;
                row.repId = null;
                row.dmId = null;
                row.lmId = null;
                cleanedCount++;
              }
            }
            return;
          }

          // Strict line guard: never assign an area from a different line
          if (rowLineId && area.lineId && area.lineId !== rowLineId) {
            return;
          }

          row.areaId = area.id;
          row.repId = area.repId || null;
          if (!row.lineId && area.lineId) {
            row.lineId = area.lineId;
          }
          const chainKey = `${area.repId || ""}||${area.id}||${row.lineId || area.lineId || ""}`;
          let chainIds = chainCache.get(chainKey);
          if (!chainIds) {
            chainIds = resolveRepHierarchyChain(area.repId || null, area, row.lineId || area.lineId || null);
            chainCache.set(chainKey, chainIds);
          }
          row.dmId = chainIds.dmId;
          row.lmId = chainIds.lmId;
          matchedCount++;
        });
        if (matchedCount || cleanedCount) {
          this.applyCutPointAndBulk(false);
          if (shouldAutoSave) {
            autoSave("distributorSales", "applyAreaMatching", { matchedCount, cleanedCount });
          }
        }
        return matchedCount;
      },

      /**
       * Retroactively applies a pharmacy territory override to existing sales rows
       * according to the specified effective retroactive scope.
       */
      applyPharmacyOverride(override) {
        if (!override || !override.distributorId) return 0;
        const mode = override.mode || "single";

        let area = null;
        let targetLineId = null;
        if (mode === "bulk") {
          targetLineId = override.lineId || null;
          if (!targetLineId) return 0;
        } else {
          area = store.areas.getById(override.areaId);
          if (!area) return 0;
          targetLineId = area.lineId || null;
        }

        // Derived rows (split children / bulk) are rebuilt from scratch below
        this.removeBulkRows();
        this.removeSplitRows();

        const chainIds = resolveRepHierarchyChain(area ? (area.repId || null) : null, area, targetLineId);
        const dmId = chainIds.dmId;
        const lmId = chainIds.lmId;
        const targetDistId = normalizeDistId(override.distributorId);

        let updatedCount = 0;
        this.getAll().forEach((row) => {
          if (normalizeDistId(row.distributorId) !== targetDistId) return;

          if (!pharmacyIdentityMatches(override.pharmacyCode, override.pharmacyName, row.pharmacyCode, row.pharmacyName)) return;

          // Only apply override to rows of the same line (if the override targets a specific line)
          if (targetLineId && row.lineId && row.lineId !== targetLineId) return;

          // Check effective retroactive scope
          const rowMonth = row.month || (row.date ? String(row.date).slice(0, 7) : null);
          if (override.effectiveScope === "future_only") {
            return;
          }
          if (override.effectiveScope === "from_month" && override.effectiveFromMonth) {
            if (rowMonth && rowMonth < override.effectiveFromMonth) return;
          }

          if (mode === "bulk") {
            // Drop the old attribution; standard alias matching re-assigns it below
            row.areaId = null;
            row.repId = null;
            row.dmId = null;
            row.lmId = null;
          } else {
            row.areaId = area.id;
            row.repId = area.repId || null;
            row.dmId = dmId;
            row.lmId = lmId;
          }
          updatedCount++;
        });

        if (mode === "bulk" && updatedCount > 0) {
          this.applyAreaMatching(false, false);
        }

        // Rebuild split children + bulk rows
        this.applyCutPointAndBulk(false);
        if (updatedCount > 0) {
          autoSave("distributorSales", "applyPharmacyOverride", {
            overrideId: override.id,
            updatedCount,
          });
        }
        return updatedCount;
      },

      /**
       * Reverts sales rows affected by a deleted pharmacy override back to standard alias matching.
       */
      revertPharmacyOverride(override) {
        if (!override || !override.distributorId) return 0;
        const overrideArea = override.areaId && store.areas ? store.areas.getById(override.areaId) : null;
        const revertLineId = overrideArea ? overrideArea.lineId : override.lineId || null;

        // Restore split parents / capped rows and drop derived rows first
        this.removeBulkRows();
        this.removeSplitRows();

        let revertedCount = 0;
        const targetDist = normalizeDistId(override.distributorId);
        this.getAll().forEach((row) => {
          if (normalizeDistId(row.distributorId) !== targetDist && row.distributorId !== override.distributorId) return;

          if (!pharmacyIdentityMatches(override.pharmacyCode, override.pharmacyName, row.pharmacyCode, row.pharmacyName)) return;

          // Only revert if row belongs to the overridden line
          if (revertLineId && row.lineId && row.lineId !== revertLineId) return;

          // Only revert rows that match the scope of this override
          const rowMonth = row.month || (row.date ? String(row.date).slice(0, 7) : null);
          if (override.effectiveScope === "future_only") {
            if (override.createdMonth && rowMonth && rowMonth < override.createdMonth) return;
          } else if (override.effectiveScope === "from_month" && override.effectiveFromMonth) {
            if (rowMonth && rowMonth < override.effectiveFromMonth) return;
          }

          // Only revert if row was assigned to the overridden area
          if (override.areaId && row.areaId !== override.areaId) return;

          row.areaId = null;
          row.repId = null;
          row.dmId = null;
          row.lmId = null;
          revertedCount++;
        });

        // Re-run standard matching on unassigned rows to restore alias mapping
        this.applyAreaMatching(false, false);
        this.applyCutPointAndBulk();
        return revertedCount;
      },
      /**
       * Re-attributes all sales rows assigned to an area when that area's assigned
       * medical representative is changed by Admin.
       */
      rematchAreaSales(areaId, newRepId, effectiveFromMonth = null) {
        if (!areaId) return 0;
        const areaObj = store.areas ? store.areas.getById(areaId) : null;
        const { dmId, lmId } = resolveRepHierarchyChain(newRepId || null, areaObj, areaObj ? areaObj.lineId : null);

        let updatedCount = 0;
        this.getAll().forEach((row) => {
          if (row.areaId === areaId) {
            const rowMonth = row.month || (row.date ? String(row.date).slice(0, 7) : null);
            if (!effectiveFromMonth || !rowMonth || rowMonth >= effectiveFromMonth) {
              row.repId = newRepId || null;
              row.dmId = dmId;
              row.lmId = lmId;
              updatedCount++;
            }
          }
        });
        if (updatedCount) {
          autoSave("distributorSales", "rematchAreaSales", { areaId, newRepId, updatedCount });
        }
        return updatedCount;
      },
      /**
       * Clears areaId, repId, dmId, lmId on sales rows matched with this distributor
       * and raw territory text when an alias is removed.
       */
      unmatchAliasRows(distributorId, rawText) {
        if (!distributorId || !rawText) return 0;
        const normalized = normArabicKey(rawText);
        const targetDist = normalizeDistId(distributorId);
        let unlinkedCount = 0;
        this.getAll().forEach((row) => {
          if (
            row.salesType !== "bulk" &&
            !row.splitParentId &&
            (normalizeDistId(row.distributorId) === targetDist || row.distributorId === distributorId) &&
            normArabicKey(row.areaRaw) === normalized
          ) {
            row.areaId = null;
            row.repId = null;
            row.dmId = null;
            row.lmId = null;
            unlinkedCount++;
          }
        });
        if (unlinkedCount) {
          this.applyCutPointAndBulk(false);
          autoSave("distributorSales", "unmatchAliasRows", { distributorId: targetDist, rawText, unlinkedCount });
        }
        return unlinkedCount;
      },
      /**
       * Clears lineId and productId on sales rows matched with this distributor
       * and raw product text when a product alias is removed.
       */
      unmatchProductAliasRows(distributorId, rawText) {
        if (!distributorId || !rawText) return 0;
        const normalized = normArabicKey(rawText);
        const targetDist = normalizeDistId(distributorId);
        let unlinkedCount = 0;
        this.getAll().forEach((row) => {
          const rawProductText = row.product !== undefined && row.product !== null && row.product !== "" ? row.product : row.productRaw;
          if (
            row.salesType !== "bulk" &&
            !row.splitParentId &&
            (normalizeDistId(row.distributorId) === targetDist || row.distributorId === distributorId) &&
            normArabicKey(rawProductText) === normalized
          ) {
            row.lineId = null;
            row.productId = null;
            unlinkedCount++;
          }
        });
        if (unlinkedCount) {
          this.applyCutPointAndBulk(false);
          autoSave("distributorSales", "unmatchProductAliasRows", { distributorId: targetDist, rawText, unlinkedCount });
        }
        return unlinkedCount;
      },
      /**
       * Distinct (distributorId, product-raw-text) pairs among rows with
       * no resolved Line yet and no product alias -- these need an admin
       * to pick the real product for them once, via
       * productLines.addProductAlias().
       */
      getPendingProductTexts() {
        const rows = this.getAll().filter((s) => (!s.productId || !s.lineId) && s.product);
        const seen = {};
        const pending = [];
        rows.forEach((row) => {
          if (store.productLines.findProductByAlias(row.distributorId, row.product)) return;
          const key = row.distributorId + "||" + String(row.product).trim().toLowerCase();
          if (seen[key]) {
            seen[key].count++;
            return;
          }
          const entry = { distributorId: row.distributorId, productRaw: row.product, count: 1 };
          seen[key] = entry;
          pending.push(entry);
        });
        return pending;
      },
      /**
       * Fills in lineId (and productId) on every row whose raw product
       * text now has a matching alias. Doesn't touch repId/areaId --
       * product matching and area matching are independent and can
       * resolve in either order.
       */
      applyProductMatching(shouldAutoSave = true) {
        const rows = this.getAll().filter((s) => (!s.productId || !s.lineId) && s.product);
        let matchedCount = 0;
        let cleanedCount = 0;
        const productCache = new Map();
        const areaByIdCache = new Map((window.MASTER_DATA.areas || []).map((a) => [a.id, a]));
        rows.forEach((row) => {
          const cacheKey = `${row.distributorId}||${normArabicKey(row.product)}`;
          let match = productCache.get(cacheKey);
          if (match === undefined) {
            match = store.productLines.findProductByAlias(row.distributorId, row.product) || null;
            productCache.set(cacheKey, match);
          }
          if (!match) return;
          row.lineId = match.line.id;
          row.productId = match.product.id;

          // If row was previously assigned to an area from a different line, clear it
          if (row.areaId) {
            const assignedArea = areaByIdCache.get(row.areaId) || store.areas.getById(row.areaId);
            if (assignedArea && assignedArea.lineId && assignedArea.lineId !== match.line.id) {
              row.areaId = null;
              row.repId = null;
              row.dmId = null;
              row.lmId = null;
            }
          }
          matchedCount++;
        });
        if (matchedCount && shouldAutoSave) {
          autoSave("distributorSales", "applyProductMatching", { matchedCount });
        }
        return matchedCount;
      },

      /**
       * Removes all previously generated Bulk rows so they can be
       * recalculated cleanly. Bulk rows are identified by salesType === "bulk".
       */
      removeBulkRows() {
        if (!window.MASTER_DATA.distributorSales) return 0;
        const before = window.MASTER_DATA.distributorSales.length;
        window.MASTER_DATA.distributorSales = window.MASTER_DATA.distributorSales.filter(
          (s) => s.salesType !== "bulk",
        );
        // Restore capped quantities/values, then reset markers on remaining rows
        window.MASTER_DATA.distributorSales.forEach((s) => {
          if ("cappedOrigValue" in s || "cappedOrigQuantity" in s) {
            if ("cappedOrigQuantity" in s) s.quantity = s.cappedOrigQuantity;
            if ("cappedOrigValue" in s) s.value = s.cappedOrigValue;
          } else if (s.cappedQty !== undefined && s.cappedQty !== null) {
            // Legacy rows capped before the original values were stored
            const q = parseFloat(s.quantity);
            if (s.quantity === null || s.quantity === undefined) {
              s.value = parseFloat(s.cappedQty) || 0;
            } else if (q > 0) {
              s.value = Math.round(((parseFloat(s.value) || 0) * parseFloat(s.cappedQty) / q) * 100) / 100;
              s.quantity = s.cappedQty;
            }
          }
          delete s.salesType;
          delete s.bulkWeight;
          delete s.originalSaleId;
          delete s.cappedQty;
          delete s.cappedOrigQuantity;
          delete s.cappedOrigValue;
          delete s.forcedBulk;
          delete s.zeroedByBulk;
        });
        return before - window.MASTER_DATA.distributorSales.length;
      },

      /**
       * Removes rows generated by a "split across areas" override and restores the
       * original quantity/value on the parent rows.
       */
      removeSplitRows() {
        if (!window.MASTER_DATA.distributorSales) return 0;
        const before = window.MASTER_DATA.distributorSales.length;
        window.MASTER_DATA.distributorSales = window.MASTER_DATA.distributorSales.filter(
          (s) => !s.splitParentId,
        );
        window.MASTER_DATA.distributorSales.forEach((s) => {
          if (s.isSplitParent) {
            s.quantity = s.splitOrigQuantity;
            s.value = s.splitOrigValue;
            delete s.isSplitParent;
            delete s.splitOrigQuantity;
            delete s.splitOrigValue;
            delete s.splitPercent;
          }
        });
        return before - window.MASTER_DATA.distributorSales.length;
      },

      /**
       * Applies "split" pharmacy overrides: each matching row keeps its first area's
       * percentage share and one child row is generated per extra area. Totals are
       * preserved exactly (last share takes the rounding remainder).
       * Must run on a clean state (after removeBulkRows + removeSplitRows).
       * Returns the number of child rows created. Does not autosave.
       */
      applyPharmacySplits() {
        if (!store.pharmacyOverrides) return 0;
        const splitOverrides = store.pharmacyOverrides
          .getAll()
          .filter((o) => o.mode === "split" && Array.isArray(o.splits) && o.splits.length >= 2);
        if (!splitOverrides.length) return 0;

        const round2 = (n) => Math.round(n * 100) / 100;
        const chain = (area) => {
          const { dmId, lmId } = resolveRepHierarchyChain(area.repId || null, area, area.lineId || null);
          return {
            areaId: area.id,
            repId: area.repId || null,
            dmId,
            lmId,
          };
        };

        const children = [];
        this.getAll().forEach((row) => {
          if (row.salesType === "bulk" || row.splitParentId || row.isSplitParent) return;
          const o = store.pharmacyOverrides.findMatchForRow(row);
          if (!o || o.mode !== "split" || !Array.isArray(o.splits) || o.splits.length < 2) return;

          const parts = o.splits.map((sp) => ({
            area: store.areas.getById(sp.areaId),
            pct: Number(sp.percent),
          }));
          if (parts.some((p) => !p.area || !(p.pct > 0))) return;
          const total = parts.reduce((a, p) => a + p.pct, 0);
          if (Math.abs(total - 100) > 0.01) return;

          let rowLine = row.lineId || null;
          if (!rowLine && row.productId) {
            const pm = store.productLines.findProductById(row.productId);
            if (pm && pm.line) rowLine = pm.line.id;
          }
          if (parts.some((p) => rowLine && p.area.lineId && p.area.lineId !== rowLine)) return;

          const hasQty = row.quantity !== null && row.quantity !== undefined;
          const origQty = hasQty ? parseFloat(row.quantity) || 0 : null;
          const origVal = parseFloat(row.value) || 0;
          const snapshot = { ...row };

          let usedQty = 0;
          let usedVal = 0;
          const shares = parts.map((p, i) => {
            const last = i === parts.length - 1;
            const q = hasQty ? (last ? round2(origQty - usedQty) : round2((origQty * p.pct) / 100)) : null;
            const v = last ? round2(origVal - usedVal) : round2((origVal * p.pct) / 100);
            if (hasQty) usedQty += q;
            usedVal += v;
            return { q, v };
          });

          // Parent row keeps the first share
          row.isSplitParent = true;
          row.splitOrigQuantity = hasQty ? snapshot.quantity : null;
          row.splitOrigValue = snapshot.value;
          row.splitPercent = parts[0].pct;
          row.quantity = shares[0].q;
          row.value = shares[0].v;
          Object.assign(row, chain(parts[0].area));
          if (!row.lineId && parts[0].area.lineId) row.lineId = parts[0].area.lineId;

          for (let i = 1; i < parts.length; i++) {
            const child = { ...snapshot };
            delete child.isSplitParent;
            delete child.splitOrigQuantity;
            delete child.splitOrigValue;
            child.id = row.id + "__s" + i;
            child.splitParentId = row.id;
            child.splitPercent = parts[i].pct;
            child.quantity = shares[i].q;
            child.value = shares[i].v;
            Object.assign(child, chain(parts[i].area));
            if (!child.lineId && parts[i].area.lineId) child.lineId = parts[i].area.lineId;
            children.push(child);
          }
        });

        if (children.length) {
          if (!window.MASTER_DATA.distributorSales) window.MASTER_DATA.distributorSales = [];
          window.MASTER_DATA.distributorSales.push(...children);
        }
        return children.length;
      },

      /**
       * Core Bulk/Ceiling Engine.
       * Order: remove old bulk rows -> remove old split rows -> apply split overrides -> bulk.
       * For each product:
       *   - Rows of pharmacies flagged "All Bulk" (override mode "bulk") are treated with
       *     cutPoint 0: everything becomes Bulk, spread over bricks by their weights.
       *     (If the product has no brick weights, the rows simply stay Private.)
       *   - Other rows: if cutPoint > 0 and weights exist, the pharmacy-month total above the
       *     cutPoint is capped (Private) and the surplus spread by weight % (Bulk).
       *
       * Generated Bulk rows carry salesType:"bulk", bulkWeight, originalSaleId.
       * Original rows carry salesType:"private".
       */
      applyCutPointAndBulk(shouldAutoSave = true) {
        const emptySummary = { processedProducts: 0, bulkRowsCreated: 0, splitRowsCreated: 0, skippedNoWeights: 0 };
        if (!this.getAll().length) {
          this.lastEngineSummary = emptySummary;
          return { ...emptySummary };
        }

        // 1. Remove previously generated derived rows (restores original values)
        this.removeBulkRows();
        this.removeSplitRows();

        // 2. Apply pharmacy split overrides
        const splitRowsCreated = this.applyPharmacySplits();

        const sales = this.getAll(); // re-read after cleanup
        const allLines = store.productLines.getAll();
        const allWeights = store.bulkWeights.getAll();
        const allAreas = store.areas.getAll();

        // Build product map: productId -> { cutPoint, lineId }
        const productMap = {};
        allLines.forEach((line) => {
          if (!Array.isArray(line.products)) return;
          line.products.forEach((prod) => {
            productMap[prod.id] = {
              cutPoint: parseFloat(prod.cutPoint) || 0,
              lineId: line.id,
              name: prod.name,
            };
          });
        });

        const areaById = new Map(allAreas.map((a) => [a.id, a]));
        let processedProducts = 0;
        let bulkRowsCreated = 0;
        let skippedNoWeights = 0;
        let seq = 0;
        const stamp = Date.now();
        const newBulkRows = [];

        const processGroup = (rows, month, productId, pInfo, weights, cutPoint, forced) => {
          if (!rows.length) return;
          const totalQty = rows.reduce((a, r) => a + (parseFloat(r.quantity) || 0), 0);
          const totalValue = rows.reduce((a, r) => a + (parseFloat(r.value) || 0), 0);
          // Skip groups with negative or zero totals (returns/credits)
          if (totalQty <= 0 && totalValue <= 0) {
            rows.forEach((r) => { r.salesType = "private"; });
            return;
          }
          if (!weights.length || !(weights.reduce((a, w) => a + (parseFloat(w.weight) || 0), 0) > 0)) {
            if (forced) skippedNoWeights++;
            rows.forEach((r) => { r.salesType = "private"; });
            return;
          }

          // cutPoint is compared against quantity (units) when available, otherwise value
          const hasQty = rows.some((r) => r.quantity !== null && r.quantity !== undefined);
          const comparisonValue = hasQty ? totalQty : totalValue;
          if (comparisonValue <= 0) {
            rows.forEach((r) => { r.salesType = "private"; });
            return;
          }
          if (!forced && comparisonValue <= cutPoint) {
            rows.forEach((r) => { r.salesType = "private"; });
            return;
          }

          const surplus = forced ? comparisonValue : comparisonValue - cutPoint;
          const surplusRatio = surplus / comparisonValue;

          rows.forEach((r) => {
            r.salesType = "private";
            const rowQty = parseFloat(r.quantity) || 0;
            const rowValue = parseFloat(r.value) || 0;
            // Guard: use already-saved original values if present (prevents double-apply)
            if (!("cappedOrigQuantity" in r)) {
              r.cappedOrigQuantity = r.quantity === undefined ? null : r.quantity;
            }
            if (!("cappedOrigValue" in r)) {
              r.cappedOrigValue = r.value;
            }
            if (hasQty) {
              r.cappedQty = r.quantity;
              // A missing quantity stays missing, never capped into 0.
              r.quantity = (r.quantity === null || r.quantity === undefined)
                ? null
                : Math.round(rowQty * (1 - surplusRatio) * 100) / 100;
              r.value = Math.round(rowValue * (1 - surplusRatio) * 100) / 100;
            } else {
              r.cappedQty = r.value;
              r.value = Math.round(rowValue * (1 - surplusRatio) * 100) / 100;
            }
            if (forced) {
              r.forcedBulk = true;
              r.zeroedByBulk = true;
            }
          });

          // Distribute surplus by weight, renormalized proportionally:
          // weights that no longer sum to 100 (e.g. an area was deleted)
          // must neither lose nor duplicate surplus. Last brick absorbs
          // the rounding remainder.
          const weightSum = weights.reduce((acc, w) => acc + (parseFloat(w.weight) || 0), 0);
          if (!(weightSum > 0)) {
            if (forced) skippedNoWeights++;
            return;
          }
          const absorbRemainder = true;
          const totalSurplusQty = hasQty ? Math.round(surplus * 100) / 100 : null;
          const totalSurplusVal = Math.round((hasQty ? totalValue * surplusRatio : surplus) * 100) / 100;
          let allocatedQty = 0;
          let allocatedVal = 0;

          weights.forEach((w, wIdx) => {
            const targetArea = areaById.get(w.areaId);
            const isLast = absorbRemainder && wIdx === weights.length - 1;
            const shareQty = hasQty
              ? (isLast
                ? Math.round((totalSurplusQty - allocatedQty) * 100) / 100
                : Math.round(surplus * ((parseFloat(w.weight) || 0) / weightSum) * 100) / 100)
              : null;
            const shareValue = isLast
              ? Math.round((totalSurplusVal - allocatedVal) * 100) / 100
              : (hasQty
                ? Math.round(totalValue * surplusRatio * ((parseFloat(w.weight) || 0) / weightSum) * 100) / 100
                : Math.round(surplus * ((parseFloat(w.weight) || 0) / weightSum) * 100) / 100);
            if (hasQty) allocatedQty = Math.round((allocatedQty + shareQty) * 100) / 100;
            allocatedVal = Math.round((allocatedVal + shareValue) * 100) / 100;

            if (shareQty !== null && shareQty === 0 && shareValue === 0) return;

            const bulkRow = {
              id: "bulk_" + stamp + "_" + seq++ + "_" + Math.floor(Math.random() * 100000),
              salesType: "bulk",
              bulkWeight: Math.round(((parseFloat(w.weight) || 0) / weightSum) * 100 * 10000) / 10000,
              originalSaleId: rows[0].id,
              batchId: rows[0].batchId,
              distributorId: rows[0].distributorId,
              month: month,
              date: rows[0].date,
              product: pInfo.name,
              productId: productId,
              lineId: pInfo.lineId,
              pharmacyCode: rows[0].pharmacyCode,
              pharmacyName: rows[0].pharmacyName,
              areaRaw: targetArea ? targetArea.name : "",
              areaId: w.areaId,
              repId: targetArea ? targetArea.repId || null : null,
              dmId: null,
              lmId: null,
              quantity: shareQty,
              value: shareValue,
            };
            if (forced) bulkRow.forcedBulk = true;
            newBulkRows.push(bulkRow);
            bulkRowsCreated++;
          });
        };

        // 3. Per product
        Object.entries(productMap).forEach(([productId, pInfo]) => {
          // Only weights pointing at a live area of this line can receive
          // surplus; the rest is renormalized over the survivors above.
          const weights = allWeights.filter((w) => {
            if (w.productId !== productId || !(parseFloat(w.weight) > 0)) return false;
            const area = areaById.get(w.areaId);
            return Boolean(area && (!area.lineId || area.lineId === pInfo.lineId));
          });
          const prodSales = sales.filter((s) => s.productId === productId);
          if (!prodSales.length) return;

          // Group by (distributor + pharmacy identity + month); split forced-bulk rows apart
          const groups = {};
          prodSales.forEach((s) => {
            const codeKey = normPharmacyCode(s.pharmacyCode);
            const nameKey = normArabicKey(s.pharmacyName);
            // Anonymous rows (no code, no name) are not one pharmacy:
            // each stands alone so strangers never share a cutPoint.
            const pharmKey = (codeKey || nameKey)
              ? (s.distributorId || "") + "||" + (codeKey ? "code:" + codeKey : "name:" + nameKey)
              : (s.distributorId || "") + "||anon:" + s.id;
            const groupKey = pharmKey + "||" + (s.month || "");
            if (!groups[groupKey]) groups[groupKey] = { month: s.month, forcedRows: [], normalRows: [] };
            const ov = store.pharmacyOverrides ? store.pharmacyOverrides.findMatchForRow(s) : null;
            if (ov && ov.mode === "bulk") groups[groupKey].forcedRows.push(s);
            else groups[groupKey].normalRows.push(s);
          });

          let touched = false;
          Object.values(groups).forEach((g) => {
            if (g.forcedRows.length) {
              touched = touched || weights.length > 0;
              processGroup(g.forcedRows, g.month, productId, pInfo, weights, 0, true);
            }
            if (g.normalRows.length) {
              if (pInfo.cutPoint > 0 && weights.length) {
                touched = true;
                processGroup(g.normalRows, g.month, productId, pInfo, weights, pInfo.cutPoint, false);
              }
            }
          });
          if (touched) processedProducts++;
        });

        // 4. Mark remaining rows that have no salesType as private
        this.getAll().forEach((s) => {
          if (!s.salesType) s.salesType = "private";
        });

        // 5. Append all generated Bulk rows
        if (newBulkRows.length > 0) {
          if (!window.MASTER_DATA.distributorSales) window.MASTER_DATA.distributorSales = [];
          window.MASTER_DATA.distributorSales.push(...newBulkRows);

          // Resolve DM/LM hierarchy for all bulk rows (including vacant bricks)
          newBulkRows.forEach((r) => {
            const areaObj = r.areaId ? (areaById.get(r.areaId) || null) : null;
            const { dmId, lmId } = resolveRepHierarchyChain(r.repId || null, areaObj, r.lineId || null);
            r.dmId = dmId;
            r.lmId = lmId;
          });
        }

        if (shouldAutoSave) {
          autoSave("distributorSales", "applyCutPointAndBulk", {
            processedProducts,
            bulkRowsCreated,
            splitRowsCreated,
          });
        }

        const summary = { processedProducts, bulkRowsCreated, splitRowsCreated, skippedNoWeights };
        this.lastEngineSummary = summary;
        return { ...summary };
      },
    },

    // ==========================================
    // Section: Leaves Module
    // ==========================================
    leaves: {
      getAll() {
        return window.MASTER_DATA.leaves || [];
      },
      getById(id) {
        return (window.MASTER_DATA.leaves || []).find((l) => l.id === id);
      },
      add(leaveObj) {
        if (!window.MASTER_DATA.leaves) window.MASTER_DATA.leaves = [];
        window.MASTER_DATA.leaves.unshift(leaveObj);
        autoSave("leaves", "create", leaveObj);
        return leaveObj;
      },
      update(leaveId, updates) {
        const l = this.getById(leaveId);
        if (!l) return null;
        Object.assign(l, updates);
        autoSave("leaves", "update", l);
        return l;
      },
      save(leaveObj) {
        if (!leaveObj) return null;
        if (!window.MASTER_DATA.leaves) window.MASTER_DATA.leaves = [];
        const leaves = window.MASTER_DATA.leaves;
        const idx = leaveObj.id ? leaves.findIndex((l) => l.id === leaveObj.id) : -1;
        let savedLeave;
        if (idx >= 0) {
          leaves[idx] = { ...leaves[idx], ...leaveObj };
          savedLeave = leaves[idx];
        } else {
          savedLeave = leaveObj.id ? { ...leaveObj } : { ...leaveObj, id: nextStoreId("lv_") };
          leaves.unshift(savedLeave);
        }
        autoSave("leaves", idx >= 0 ? "update" : "create", savedLeave);
        return savedLeave;
      },
      delete(id) {
        if (!window.MASTER_DATA.leaves) return false;
        const before = window.MASTER_DATA.leaves.length;
        window.MASTER_DATA.leaves = window.MASTER_DATA.leaves.filter((l) => l.id !== id);
        const changed = window.MASTER_DATA.leaves.length !== before;
        if (changed) autoSave("leaves", "delete", { id });
        return changed;
      },
    },

    // ==========================================
    // Section: Company Settings Module
    // ==========================================
    companySettings: {
      get() {
        if (!window.MASTER_DATA.companySettings) {
          try {
            const cached = localStorage.getItem("pharma_company_settings");
            if (cached) {
              window.MASTER_DATA.companySettings = JSON.parse(cached);
            }
          } catch (e) {}
        }
        if (!window.MASTER_DATA.companySettings) {
          window.MASTER_DATA.companySettings = {
            requireGpsValidation: true,
            gpsMaxDistanceMeters: 200,
            defaultDailyVisitsTarget: 8.0,
            minPmVisitsPerDay: 4,
            allowLeaveRollover: true,
            leaveRolloverGraceMonths: 3,
            leaveRolloverMaxDays: 5,
            isThursdayWeekend: false,
            visitBacklogLimitDays: 2,
            plannedVisitExpiryDays: 7,
            missingDaysTargetDeduction: 0,
            targetPrivatePercentByLine: {},
            approvalWorkflows: {
              commercialServices: {
                requireDm: true,
                requireLm: true,
                requireBu: true,
                requireGm: false,
                buThresholdMode: "all",
                buThresholdAmount: 5000,
                autoSkipSubmitterRole: true,
              },
              marketingServices: {
                requirePm: true,
                requireDm: false,
                requireLm: false,
                requireBu: true,
                buThresholdMode: "all",
                buThresholdAmount: 10000,
                autoSkipSubmitterRole: true,
              },
              expenses: {
                requireDm: true,
                requireLm: true,
                requireHr: true,
                requireDisbursement: true,
                requireBuThreshold: false,
                buThresholdAmount: 10000,
                autoSkipSubmitterRole: true,
              },
              leaves: {
                requireDm: true,
                requireLm: true,
                requireBu: false,
                requireHr: true,
                autoSkipSubmitterRole: true,
              },
              plans: {
                requireDm: true,
                requireLm: false,
                requireBu: false,
              },
              relocation: {
                requireDm: true,
                requireLm: false,
                requireBu: false,
              }
            },
            branding: {
              logoUrl: "images/pharma-icon-192.png",
              taglineEn: "Empowering Medical Representatives",
              taglineAr: "Empowering Medical Representatives",
              descEn: "Streamline your workflow, manage relationships, and drive performance with our comprehensive CRM solution.",
              descAr: "Streamline your workflow, manage relationships, and drive performance with our comprehensive CRM solution.",
              gradient: "linear-gradient(135deg, #0d6efd 0%, #4dabf7 100%)"
            }
          };
        } else {
          if (window.MASTER_DATA.companySettings.requireGpsValidation === undefined) {
            window.MASTER_DATA.companySettings.requireGpsValidation = true;
          }
          if (window.MASTER_DATA.companySettings.gpsMaxDistanceMeters === undefined) {
            window.MASTER_DATA.companySettings.gpsMaxDistanceMeters = 200;
          }
          if (window.MASTER_DATA.companySettings.defaultDailyVisitsTarget === undefined) {
            window.MASTER_DATA.companySettings.defaultDailyVisitsTarget = 8.0;
          }
          if (window.MASTER_DATA.companySettings.minPmVisitsPerDay === undefined) {
            window.MASTER_DATA.companySettings.minPmVisitsPerDay = 4;
          }
          if (window.MASTER_DATA.companySettings.allowLeaveRollover === undefined) {
            window.MASTER_DATA.companySettings.allowLeaveRollover = true;
          }
          if (window.MASTER_DATA.companySettings.leaveRolloverGraceMonths === undefined) {
            window.MASTER_DATA.companySettings.leaveRolloverGraceMonths = 3;
          }
          if (window.MASTER_DATA.companySettings.leaveRolloverMaxDays === undefined) {
            window.MASTER_DATA.companySettings.leaveRolloverMaxDays = 5;
          }
          if (window.MASTER_DATA.companySettings.isThursdayWeekend === undefined) {
            window.MASTER_DATA.companySettings.isThursdayWeekend = false;
          }
          if (window.MASTER_DATA.companySettings.visitBacklogLimitDays === undefined) {
            window.MASTER_DATA.companySettings.visitBacklogLimitDays = 2;
          }
          if (window.MASTER_DATA.companySettings.plannedVisitExpiryDays === undefined) {
            window.MASTER_DATA.companySettings.plannedVisitExpiryDays = 7;
          }
          if (window.MASTER_DATA.companySettings.missingDaysTargetDeduction === undefined) {
            window.MASTER_DATA.companySettings.missingDaysTargetDeduction = 0;
          }
          if (!window.MASTER_DATA.companySettings.targetPrivatePercentByLine || typeof window.MASTER_DATA.companySettings.targetPrivatePercentByLine !== "object") {
            window.MASTER_DATA.companySettings.targetPrivatePercentByLine = {};
          }
          if (!window.MASTER_DATA.companySettings.approvalWorkflows) {
            window.MASTER_DATA.companySettings.approvalWorkflows = {
              commercialServices: {
                requireDm: true,
                requireLm: true,
                requireBu: true,
                requireGm: false,
                buThresholdMode: "all",
                buThresholdAmount: 5000,
                autoSkipSubmitterRole: true,
              },
              marketingServices: {
                requirePm: true,
                requireDm: false,
                requireLm: false,
                requireBu: true,
                buThresholdMode: "all",
                buThresholdAmount: 10000,
                autoSkipSubmitterRole: true,
              },
              expenses: {
                requireDm: true,
                requireLm: true,
                requireHr: true,
                requireDisbursement: true,
                requireBuThreshold: false,
                buThresholdAmount: 10000,
                autoSkipSubmitterRole: true,
              },
              leaves: {
                requireDm: true,
                requireLm: true,
                requireBu: false,
                requireHr: true,
                autoSkipSubmitterRole: true,
              },
              plans: {
                requireDm: true,
                requireLm: false,
                requireBu: false,
              },
              relocation: {
                requireDm: true,
                requireLm: false,
                requireBu: false,
              }
            };
          }
          if (!window.MASTER_DATA.companySettings.branding) {
            window.MASTER_DATA.companySettings.branding = {
              logoUrl: "images/pharma-icon-192.png",
              taglineEn: "Empowering Medical Representatives",
              taglineAr: "Empowering Medical Representatives",
              descEn: "Streamline your workflow, manage relationships, and drive performance with our comprehensive CRM solution.",
              descAr: "Streamline your workflow, manage relationships, and drive performance with our comprehensive CRM solution.",
              gradient: "linear-gradient(135deg, #0d6efd 0%, #4dabf7 100%)"
            };
          }
        }
        return window.MASTER_DATA.companySettings;
      },
      update(updates) {
        const current = this.get();
        Object.assign(current, updates);
        try {
          localStorage.setItem(
            "pharma_company_settings",
            JSON.stringify(current),
          );
        } catch (e) {}
        autoSave("companySettings", "update", current);
        if (window.EntityApi && typeof window.EntityApi.isEnabled === "function" && window.EntityApi.isEnabled()) {
          Promise.resolve(window.EntityApi.getSettings())
            .then((meta) => window.EntityApi.saveSettings(current, meta && meta.version))
            .catch((err) => {
              console.warn("[EntityApi] Failed to mirror companySettings update:", err && err.message ? err.message : err);
            });
        }
        return current;
      },
    },

    // ==========================================
    // Section: Workflow Notifications Module
    // ==========================================
    notifications: {
      getAll() {
        return window.MASTER_DATA.notifications || [];
      },
      getForUser(userId) {
        if (!window.MASTER_DATA.notifications) window.MASTER_DATA.notifications = [];
        return window.MASTER_DATA.notifications.filter(
          (n) => n.userId === userId || n.userId === "all"
        );
      },
      getUnreadCount(userId) {
        if (!userId) return 0;
        return this.getForUser(userId).filter(
          (n) => !n.read && !(Array.isArray(n.readBy) && n.readBy.includes(userId))
        ).length;
      },
      add(notif) {
        if (!window.MASTER_DATA.notifications) window.MASTER_DATA.notifications = [];
        if (notif && notif.id) {
          const existing = window.MASTER_DATA.notifications.find((n) => n && String(n.id) === String(notif.id));
          if (existing) return existing;
        }
        const fullNotif = {
          id: notif.id || nextStoreId("notif_"),
          userId: notif.userId || null,
          type: notif.type || "system",
          title: notif.title || notif.titleEn || "New Notification",
          message: notif.message || notif.messageEn || "",
          note: notif.note || null,
          link: notif.link || "#",
          read: false,
          createdAt: notif.createdAt || getNowIso(),
          icon: notif.icon || "🔔",
          badgeClass: notif.badgeClass || "bg-primary",
          actorName: notif.actorName || null,
          action: notif.action || null,
        };
        window.MASTER_DATA.notifications.unshift(fullNotif);
        // Cap is generous: one company-wide announcement notifies every user.
        if (window.MASTER_DATA.notifications.length > 2000) {
          window.MASTER_DATA.notifications.length = 2000;
        }
        autoSave("notifications", "create", fullNotif);
        if (typeof window.updateWorkflowNotifUI === "function") {
          window.updateWorkflowNotifUI();
        }
        return fullNotif;
      },
      markAsRead(notifId, userId = null) {
        const notif = (window.MASTER_DATA.notifications || []).find((n) => n.id === notifId);
        if (notif) {
          if (notif.userId === "all") {
            const effUid = userId || (typeof window.checkAuth === "function" ? window.checkAuth()?.id : null);
            if (effUid) {
              if (!Array.isArray(notif.readBy)) notif.readBy = [];
              if (!notif.readBy.includes(effUid)) notif.readBy.push(effUid);
            }
          } else {
            notif.read = true;
          }
          autoSave("notifications", "update", notif);
          if (typeof window.updateWorkflowNotifUI === "function") {
            window.updateWorkflowNotifUI();
          }
        }
        return notif;
      },
      markAllAsRead(userId) {
        if (!userId) return;
        let modified = false;
        (window.MASTER_DATA.notifications || []).forEach((n) => {
          if (n.userId === userId && !n.read) {
            n.read = true;
            modified = true;
          } else if (n.userId === "all") {
            if (!Array.isArray(n.readBy)) n.readBy = [];
            if (!n.readBy.includes(userId)) {
              n.readBy.push(userId);
              modified = true;
            }
          }
        });
        if (modified) {
          autoSave("notifications", "markAllRead", { userId });
          if (typeof window.updateWorkflowNotifUI === "function") {
            window.updateWorkflowNotifUI();
          }
        }
      },
      remove(notifId) {
        if (!window.MASTER_DATA.notifications) return false;
        const initialLen = window.MASTER_DATA.notifications.length;
        window.MASTER_DATA.notifications = window.MASTER_DATA.notifications.filter(
          (n) => n.id !== notifId
        );
        if (window.MASTER_DATA.notifications.length < initialLen) {
          autoSave("notifications", "delete", { id: notifId });
          if (typeof window.updateWorkflowNotifUI === "function") {
            window.updateWorkflowNotifUI();
          }
          return true;
        }
        return false;
      },
      clearAll(userId, allowBroadcasts = false) {
        if (!userId || !window.MASTER_DATA.notifications) return;
        window.MASTER_DATA.notifications = window.MASTER_DATA.notifications
          .map((n) => {
            if (n.userId === "all" && !allowBroadcasts) {
              if (!Array.isArray(n.readBy)) n.readBy = [];
              if (!n.readBy.includes(userId)) n.readBy.push(userId);
              return n;
            }
            if (n.userId === userId || (allowBroadcasts && n.userId === "all")) {
              return null;
            }
            return n;
          })
          .filter(Boolean);
        autoSave("notifications", "clearAll", { userId });
        if (typeof window.updateWorkflowNotifUI === "function") {
          window.updateWorkflowNotifUI();
        }
      },
    },

    // ==========================================
    // Section: Daily Activities Module
    // ==========================================
    activities: {
      getStorageKey(userId) {
        return userId ? `pharma_activities_data_${userId}` : null;
      },
      getAllForUser(userId) {
        if (!userId) return {};
        if (!window.MASTER_DATA._activitiesByUser) {
          window.MASTER_DATA._activitiesByUser = {};
        }
        if (!window.MASTER_DATA._activitiesByUser[userId]) {
          try {
            const key = this.getStorageKey(userId);
            const raw = key ? localStorage.getItem(key) : null;
            window.MASTER_DATA._activitiesByUser[userId] = raw ? JSON.parse(raw) : {};
          } catch (e) {
            window.MASTER_DATA._activitiesByUser[userId] = {};
          }
        }
        return window.MASTER_DATA._activitiesByUser[userId];
      },
      get(userId, dateStr) {
        if (!userId) return {};
        const userActivities = this.getAllForUser(userId);
        return userActivities[dateStr] || {};
      },
      save(userId, dateStr, period, activityData) {
        if (!userId || !dateStr || !period) return null;
        const userActivities = this.getAllForUser(userId);
        if (!userActivities[dateStr]) {
          userActivities[dateStr] = {};
        }
        userActivities[dateStr][period] = activityData;
        try {
          const key = this.getStorageKey(userId);
          if (key) localStorage.setItem(key, JSON.stringify(userActivities));
        } catch (e) {}
        autoSave("activities", "save", { userId, date: dateStr, period, activityData });
        return userActivities[dateStr][period];
      },
      delete(userId, dateStr, period) {
        if (!userId || !dateStr || !period) return false;
        const userActivities = this.getAllForUser(userId);
        if (userActivities[dateStr] && userActivities[dateStr][period]) {
          delete userActivities[dateStr][period];
          if (Object.keys(userActivities[dateStr]).length === 0) {
            delete userActivities[dateStr];
          }
          try {
            const key = this.getStorageKey(userId);
            if (key) localStorage.setItem(key, JSON.stringify(userActivities));
          } catch (e) {}
          autoSave("activities", "delete", { userId, date: dateStr, period });
          return true;
        }
        return false;
      }
    },

    // ==========================================
    // Section: Request Expenses Module
    // ==========================================
    expenses: {
      STORAGE_KEY: "pharma_expenses_data",
      getAll() {
        if (!Array.isArray(window.MASTER_DATA.expenses)) {
          try {
            const raw = localStorage.getItem(this.STORAGE_KEY);
            window.MASTER_DATA.expenses = raw ? JSON.parse(raw) : [];
          } catch (e) {
            window.MASTER_DATA.expenses = [];
          }
        }
        return window.MASTER_DATA.expenses;
      },
      getById(id) {
        return this.getAll().find((e) => e.id === id);
      },
      add(expenseObj) {
        const list = this.getAll();
        list.unshift(expenseObj);
        try {
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(list));
        } catch (e) {}
        autoSave("expenses", "create", expenseObj);
        return expenseObj;
      },
      update(id, updates) {
        const list = this.getAll();
        const item = list.find((e) => e.id === id);
        if (!item) return null;
        Object.assign(item, updates);
        try {
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(list));
        } catch (e) {}
        autoSave("expenses", "update", item);
        return item;
      },
      updateStatus(id, newStatus, approverUser, comment, nextApproverId = null) {
        const item = this.getById(id);
        if (!item) return null;
        item.status = newStatus;
        if (nextApproverId !== undefined) {
          item.nextApproverId = nextApproverId;
        }
        if (!item.history) item.history = [];
        item.history.push({
          action: newStatus,
          at: getNowIso(),
          by: approverUser ? approverUser.id : "system",
          role: approverUser ? approverUser.role : "system",
          comment: comment || "",
          nextApproverId: nextApproverId || null
        });
        const list = this.getAll();
        try {
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(list));
        } catch (e) {}
        autoSave("expenses", "statusChange", { id, newStatus, approverUser, comment, nextApproverId });
        return item;
      }
    },

    // ==========================================
    // Section: Request Services Module
    // ==========================================
    services: {
      STORAGE_KEY: "pharma_services_data",
      getAll() {
        if (!Array.isArray(window.MASTER_DATA.services)) {
          try {
            const raw = localStorage.getItem(this.STORAGE_KEY);
            window.MASTER_DATA.services = raw ? JSON.parse(raw) : [];
          } catch (e) {
            window.MASTER_DATA.services = [];
          }
        }
        return window.MASTER_DATA.services;
      },
      getById(id) {
        return this.getAll().find((s) => s.id === id);
      },
      add(serviceObj) {
        const list = this.getAll();
        list.unshift(serviceObj);
        try {
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(list));
        } catch (e) {}
        autoSave("services", "create", serviceObj);
        return serviceObj;
      },
      update(id, updates) {
        const list = this.getAll();
        const item = list.find((s) => s.id === id);
        if (!item) return null;
        Object.assign(item, updates);
        try {
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(list));
        } catch (e) {}
        autoSave("services", "update", item);
        return item;
      },
      updateStatus(id, newStatus, approverUser, comment, nextApproverId) {
        const item = this.getById(id);
        if (!item) return null;
        item.status = newStatus;
        if (nextApproverId !== undefined) {
          item.nextApproverId = nextApproverId;
        }
        if (!item.history) item.history = [];
        item.history.push({
          action: newStatus,
          at: getNowIso(),
          by: approverUser ? approverUser.id : "system",
          role: approverUser ? approverUser.role : "system",
          comment: comment || "",
          nextApproverId: nextApproverId || null
        });
        const list = this.getAll();
        try {
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(list));
        } catch (e) {}
        autoSave("services", "statusChange", { id, newStatus, approverUser, comment, nextApproverId });
        return item;
      }
    },

    // ==========================================
    // Section: Sales Promo Budgets Module
    // ==========================================
    budgets: {
      STORAGE_KEY: "pharma_sales_budgets",
      getAll() {
        if (!window.MASTER_DATA.salesBudgets) {
          try {
            const raw = localStorage.getItem(this.STORAGE_KEY);
            window.MASTER_DATA.salesBudgets = raw ? JSON.parse(raw) : null;
          } catch (e) {
            window.MASTER_DATA.salesBudgets = null;
          }
        }
        return window.MASTER_DATA.salesBudgets;
      },
      getByLine(lineId) {
        const all = this.getAll();
        return all ? all[lineId] : null;
      },
      saveAll(budgetsObj) {
        window.MASTER_DATA.salesBudgets = budgetsObj;
        try {
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(budgetsObj));
        } catch (e) {}
        autoSave("budgets", "saveAll", budgetsObj);
        return budgetsObj;
      },
      saveLineBudget(lineId, lineBudgetObj) {
        const all = this.getAll() || {};
        all[lineId] = lineBudgetObj;
        return this.saveAll(all);
      }
    },
  };

  window.store = store;

// Read the visits a user may see: server-backed, subtree-scoped by the API.
// Falls back to whatever this device still holds when the store is not ready.
window.getVisits = function getVisits() {
  try {
    if (window.store && window.store.visits && typeof window.store.visits.getAll === "function") {
      return window.store.visits.getAll();
    }
  } catch (e) {}
  return Array.isArray(window.MASTER_DATA && window.MASTER_DATA.visits) ? window.MASTER_DATA.visits : [];
};

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("online", function () {
    try {
      if (window.store && window.store.visits) {
        try {
          const q = JSON.parse(localStorage.getItem("pharma_visit_delete_queue") || "[]");
          q.forEach((id) => { if (typeof window.syncVisitToCloud === "function") window.syncVisitToCloud("delete", { id }).then((ok) => {
            if (!ok) return;
            try { const cur = JSON.parse(localStorage.getItem("pharma_visit_delete_queue") || "[]").filter((x) => String(x) !== String(id)); localStorage.setItem("pharma_visit_delete_queue", JSON.stringify(cur)); } catch (_) {}
          }).catch(() => {}); });
        } catch (_) {}
        window.store.visits.flush();
        window.store.visits.refresh();
      }
    } catch (e) {}
  });
}
  if (store.users && typeof store.users.syncAreasFromStore === "function") {
    store.users.syncAreasFromStore();
  }
})();

