/**
 * @file core-helpers.js
 * @description Hierarchy helpers and shared core utilities, extracted verbatim from app.js.
 * Loaded before app.js on every page that loads app.js.
 */

function getDynamicYears() {
  const current = (window.getSystemDate ? window.getSystemDate() : new Date()).getFullYear();
  const years = new Set([2025, 2026, current - 1, current, current + 1]);
  if (window.MASTER_DATA && Array.isArray(window.MASTER_DATA.targets)) {
    window.MASTER_DATA.targets.forEach((t) => {
      if (t.month && t.month.length >= 4) {
        const y = parseInt(t.month.slice(0, 4), 10);
        if (!isNaN(y) && y >= 2020 && y <= 2099) years.add(y);
      }
    });
  }
  return Array.from(years).sort((a, b) => a - b).map(String);
}
window.getDynamicYears = getDynamicYears;

function getVisitBacklogLimitDays() {
  const cs = (window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings) || {};
  return typeof cs.visitBacklogLimitDays === "number" ? cs.visitBacklogLimitDays : 2;
}
window.getVisitBacklogLimitDays = getVisitBacklogLimitDays;

function getVisitBacklogMinDateStr() {
  const days = getVisitBacklogLimitDays();
  const d = (window.getSystemDate && window.getSystemDate()) || new Date();
  d.setDate(d.getDate() - days);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
window.getVisitBacklogMinDateStr = getVisitBacklogMinDateStr;

function getPlannedVisitExpiryDays() {
  const cs = (window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings) || {};
  return typeof cs.plannedVisitExpiryDays === "number" ? cs.plannedVisitExpiryDays : 7;
}
window.getPlannedVisitExpiryDays = getPlannedVisitExpiryDays;

// ============================================================================
// Section 3: Recursive Hierarchy & Multi-Line Helpers
// ============================================================================
function getAllSubordinates(managerId, visited = new Set()) {
  const users = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const manager = users.find((u) => u.id === managerId);
  if (!manager) return [];

  const mgrRole = normalizeRole(manager.role);
  if (mgrRole === "admin") {
    return users.filter((u) => normalizeRole(u.role) !== "admin");
  }

  visited.add(managerId);
  const direct = users.filter((u) => (u.managerId === managerId || u.dmId === managerId) && !visited.has(u.id));
  let all = [...direct];
  direct.forEach((d) => {
    visited.add(d.id);
    all = all.concat(getAllSubordinates(d.id, visited));
  });
  return all;
}

window.getAllSubordinates = getAllSubordinates;

// ============================================================================
// Central SFE Audit Rules & Visit Validation Checks
// ============================================================================
const MIN_MINUTES_BETWEEN_VISITS = 10;

function parseTimeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== "string") return null;
  const clean = timeStr.trim();
  const match = clean.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  if (isNaN(hours) || isNaN(minutes)) return null;

  if (/pm/i.test(clean) && hours < 12) hours += 12;
  if (/am/i.test(clean) && hours === 12) hours = 0;
  return hours * 60 + minutes;
}

function checkVisitTimeConflict(repId, visitDate, visitTime, currentVisitId = null) {
  const companySettings = (window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings) || {};

  if (companySettings && companySettings.enforceVisitTimeConflict === false) {
    return { hasConflict: false };
  }

  const targetMinutes = parseTimeToMinutes(visitTime);
  if (targetMinutes === null) return { hasConflict: false };

  const list = (window.store && window.store.visits && typeof window.store.visits.getAll === "function")
    ? window.store.visits.getAll()
    : ((window.MASTER_DATA && window.MASTER_DATA.visits) || []);

  for (const v of list) {
    if (v.id === currentVisitId) continue;
    if (v.repId !== repId) continue;
    if (v.date !== visitDate) continue;
    if (v.status === "rejected" || v.status === "missed") continue;

    const existingMinutes = parseTimeToMinutes(v.time);
    if (existingMinutes === null) continue;

    const diff = Math.abs(targetMinutes - existingMinutes);
    if (diff < MIN_MINUTES_BETWEEN_VISITS) {
      return {
        hasConflict: true,
        exactMatch: diff === 0,
        diffMinutes: diff,
        conflictingVisit: v,
        minRequired: MIN_MINUTES_BETWEEN_VISITS,
      };
    }
  }

  return { hasConflict: false };
}

function isDoctorAlreadyVisitedToday(doctorId, visitDate, repId, currentVisitId = null) {
  if (!doctorId || !visitDate) return false;
  const list = (window.store && window.store.visits)
    ? window.store.visits.getAll()
    : (typeof demoVisits !== "undefined" && Array.isArray(demoVisits))
      ? demoVisits
      : (window.MASTER_DATA && window.MASTER_DATA.visits) || [];

  return list.some((v) =>
    String(v.id) !== String(currentVisitId) &&
    v.repId === repId &&
    (v.doctorId === doctorId || v.targetId === doctorId) &&
    v.date === visitDate &&
    v.status !== "rejected" &&
    v.status !== "missed"
  );
}

function checkVisitDateAllowed(dateStr, repId, lang) {
  if (!dateStr) return { allowed: true };

  // 1. Official public holidays check
  const storeHolidays = (window.store && window.store.publicHolidays && typeof window.store.publicHolidays.getAll === "function")
    ? (window.store.publicHolidays.getAll() || [])
    : [];
  const holidays = [
    ...storeHolidays,
    ...((window.MASTER_DATA && Array.isArray(window.MASTER_DATA.publicHolidays)) ? window.MASTER_DATA.publicHolidays : [])
  ];
  try {
    const cachedHolidays = localStorage.getItem("pharma_public_holidays");
    if (cachedHolidays) {
      const parsed = JSON.parse(cachedHolidays);
      if (Array.isArray(parsed)) holidays.push(...parsed);
    }
  } catch (e) {}

  const holiday = holidays.find((h) => h.date === dateStr && String(h.duration || "").toLowerCase() !== "half");
  if (holiday) {
    const hTitle = holiday.title || "Public Holiday";
    const msg = `Recording or saving visits on holidays is not permitted: The selected date (${dateStr}) is an official holiday (${hTitle}).`;
    return { allowed: false, reason: "public_holiday", message: msg };
  }

  // 2. Employee leaves check
  const leaves = (window.store && window.store.leaves
    ? window.store.leaves.getAll()
    : (window.MASTER_DATA && window.MASTER_DATA.leaves)) || [];

  const matchedLeave = leaves.find((l) => {
    if (l.userId !== repId) return false;
    const st = String(l.status || "").toLowerCase().trim();
    // Only an approved full-day leave blocks visits; a pending request and
    // the working half of a half-day leave stay bookable (SOPs counts them).
    if (st !== "approved") return false;
    if (l.isHalfDay === true || String(l.dayDuration || "").toLowerCase() === "half") return false;
    const lStart = l.startDate || l.endDate;
    const lEnd = l.endDate || l.startDate;
    if (!lStart || !lEnd) return false;
    return dateStr >= lStart && dateStr <= lEnd;
  });

  if (matchedLeave) {
    const typeNamesEn = {
      annual: "Annual",
      casual: "Casual",
      sick: "Sick",
      unpaid: "Unpaid",
      maternity: "Maternity",
    };
    const statusLabelsEn = {
      approved: "Approved",
      pending: "Pending Approval",
    };

    const lType = typeNamesEn[matchedLeave.type] || matchedLeave.type || "Leave";
    const lStatus = statusLabelsEn[matchedLeave.status] || matchedLeave.status || "Pending";
    const msg = `You have a registered leave (${lStatus}: ${lType}) on this date (${dateStr}). Recording or planning visits during leaves is not permitted.`;

    return { allowed: false, reason: "employee_leave", message: msg };
  }

  return { allowed: true };
}

window.parseTimeToMinutes = parseTimeToMinutes;
window.checkVisitTimeConflict = checkVisitTimeConflict;
window.checkVisitDateAllowed = checkVisitDateAllowed;
window.isDoctorAlreadyVisitedToday = isDoctorAlreadyVisitedToday;
window.MIN_MINUTES_BETWEEN_VISITS = MIN_MINUTES_BETWEEN_VISITS;

function getUserLines(userId) {
  const users = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  const lines = (window.store && window.store.productLines ? window.store.productLines.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.productLines) || [];
  const user = users.find((u) => u.id === userId);
  if (!user) return [];

  const assignedLineIds = [...(Array.isArray(user.lineIds) && user.lineIds.length > 0 ? user.lineIds : (user.lineId ? [user.lineId] : []))];
  lines.forEach((l) => {
    if (l.lineManagerId === userId && !assignedLineIds.includes(l.id)) {
      assignedLineIds.push(l.id);
    }
  });

  const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || '').toLowerCase();
  if (role === 'admin' || role === 'hr') {
    return lines;
  }

  if (role === 'business_unit' || role === 'general_manager') {
    const subs = typeof getAllSubordinates === 'function' ? getAllSubordinates(userId) : [];
    const subIds = subs.map((u) => u.id);

    lines.forEach((l) => {
      if (subIds.includes(l.lineManagerId) && !assignedLineIds.includes(l.id)) {
        assignedLineIds.push(l.id);
      }
    });

    subs.forEach((sub) => {
      const subLines = Array.isArray(sub.lineIds) && sub.lineIds.length > 0 ? sub.lineIds : (sub.lineId ? [sub.lineId] : []);
      subLines.forEach((lId) => {
        if (!assignedLineIds.includes(lId)) {
          assignedLineIds.push(lId);
        }
      });
    });
  }

  if (assignedLineIds.length === 0) {
    const areas = (window.store && window.store.areas ? window.store.areas.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.areas) || [];
    areas.forEach((a) => {
      const isAssigned = a.repId === userId || (user.areaIds && user.areaIds.includes(a.id));
      if (isAssigned && a.lineId && !assignedLineIds.includes(a.lineId)) {
        assignedLineIds.push(a.lineId);
      }
    });
  }

  const fallbackMgrId = user.dmId || user.managerId;
  if (assignedLineIds.length === 0 && fallbackMgrId) {
    const isRep = window.isRepRole ? window.isRepRole(user) : (role === 'medical_rep' || role === 'rep');
    if (isRep) {
      const mgr = users.find((u) => u.id === fallbackMgrId);
      if (mgr) {
        const primaryLine = mgr.lineId || (mgr.lineIds && mgr.lineIds[0]);
        if (primaryLine && !assignedLineIds.includes(primaryLine)) {
          assignedLineIds.push(primaryLine);
        }
      }
    }
  }

  return lines.filter((l) => assignedLineIds.includes(l.id));
}

window.getUserLines = getUserLines;

/**
 * Returns team members belonging to a specific product line within the user's hierarchy.
 * @param {string} lineId - Selected line ID or 'all'
 * @param {Object} user - Authenticated user object
 */
function getScopedTeamForLine(lineIdOrUser, maybeUser) {
  let lineId = lineIdOrUser;
  let user = maybeUser;
  if (lineIdOrUser && typeof lineIdOrUser === 'object' && !maybeUser) {
    user = lineIdOrUser;
    lineId = 'all';
  }
  const users = (window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || [];
  if (!user) return [];
  const role = window.normalizeRole ? window.normalizeRole(user.role) : (user.role || '').toLowerCase();

  let candidateUsers = [];
  if (role === 'medical_rep' || role === 'rep') {
    candidateUsers = [user];
  } else if (role === 'admin' || role === 'hr') {
    candidateUsers = users;
  } else if (role === 'business_unit' || role === 'bu' || role === 'general_manager' || role === 'gm') {
    const subordinates = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(user.id) : [];
    candidateUsers = [user, ...subordinates];
  } else if (role === 'line_manager' || role === 'lm') {
    const subordinates = typeof window.getAllSubordinates === 'function' ? window.getAllSubordinates(user.id) : [];
    candidateUsers = [user, ...subordinates];
  } else if (role === 'district_manager' || role === 'dm') {
    const myReps = users.filter((u) => u.managerId === user.id || u.dmId === user.id);
    candidateUsers = [user, ...myReps];
  } else if (role === 'product_manager' || role === 'pm') {
    const userLineIds = Array.isArray(user.lineIds) && user.lineIds.length > 0 ? user.lineIds : (user.lineId ? [user.lineId] : []);
    const lineUsers = users.filter((u) => {
      const uLineIds = Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []);
      return userLineIds.some((lid) => uLineIds.includes(lid));
    });
    candidateUsers = [user, ...lineUsers];
  } else {
    candidateUsers = [user];
  }

  let result = candidateUsers;
  if (lineId && lineId !== 'all') {
    result = candidateUsers.filter((u) => {
      if (u.id === user.id) return true;
      const isRep = window.isRepRole ? window.isRepRole(u) : (u.role === 'medical_rep' || u.role === 'rep');
      const uNormRole = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
      const isDM = (uNormRole === 'district_manager' || uNormRole === 'dm');
      const uLineIds = typeof window.getUserLines === 'function'
        ? window.getUserLines(u.id).map((l) => l.id)
        : (Array.isArray(u.lineIds) && u.lineIds.length > 0 ? u.lineIds : (u.lineId ? [u.lineId] : []));

      if (isRep) {
        return uLineIds.includes(lineId);
      }

      if (isDM) {
        if (uLineIds.includes(lineId)) return true;
        const subs = users.filter((sub) => sub.managerId === u.id || sub.dmId === u.id);
        return subs.some((sub) => {
          const subLines = typeof window.getUserLines === 'function'
            ? window.getUserLines(sub.id).map((l) => l.id)
            : (Array.isArray(sub.lineIds) && sub.lineIds.length > 0 ? sub.lineIds : (sub.lineId ? [sub.lineId] : []));
          return subLines.includes(lineId);
        });
      }

      if (uLineIds.includes(lineId)) return true;

      const subs = users.filter((sub) => sub.managerId === u.id || sub.dmId === u.id);
      return subs.some((sub) => {
        const subLines = typeof window.getUserLines === 'function'
          ? window.getUserLines(sub.id).map((l) => l.id)
          : (Array.isArray(sub.lineIds) && sub.lineIds.length > 0 ? sub.lineIds : (sub.lineId ? [sub.lineId] : []));
        return subLines.includes(lineId);
      });
    });
  }

  result.lms = result.filter((u) => {
    const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
    return r === 'line_manager' || r === 'lm';
  });
  result.dms = result.filter((u) => {
    const r = window.normalizeRole ? window.normalizeRole(u.role) : (u.role || '').toLowerCase();
    return r === 'district_manager' || r === 'dm';
  });
  result.reps = result.filter((u) => (window.isRepRole ? window.isRepRole(u) : (u.role === 'medical_rep' || u.role === 'rep')));
  return result;
}

window.getScopedTeamForLine = getScopedTeamForLine;

function getManagerChain(userId) {
  const users = (window.store && window.store.users && typeof window.store.users.getAll === "function"
    ? window.store.users.getAll()
    : (window.MASTER_DATA && window.MASTER_DATA.users)) || [];
  const chain = [];
  const visited = new Set();
  if (userId) visited.add(userId);
  let user = users.find((u) => u.id === userId);

  while (user && (user.managerId || user.dmId)) {
    const nextMgrId = user.managerId || user.dmId;
    if (visited.has(nextMgrId)) break;
    visited.add(nextMgrId);
    user = users.find((u) => u.id === nextMgrId);
    if (user) chain.push(user);
  }
  return chain;
}

window.getManagerChain = getManagerChain;

function canApproveFor(targetUserId) {
  const currentUser = checkAuth();
  if (!currentUser) return false;
  const role = normalizeRole(currentUser.role);
  if (role === "admin") return true;
  if (role === "general_manager") return false;

  const chain = getManagerChain(targetUserId);
  return chain.some((m) => m.id === currentUser.id);
}

window.canApproveFor = canApproveFor;

function formatVisitDateTime(dateStr, timeStr) {
  const enDays = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ];

  let dayName = "";
  let validDate = dateStr || "";

  if (dateStr) {
    const d = new Date(dateStr + "T00:00:00");
    const dayIndex = isNaN(d.getDay()) ? 0 : d.getDay();
    dayName = enDays[dayIndex];
  }

  const safeTime = timeStr || "10:00";

  return {
    dayName: dayName,
    date: validDate,
    time: safeTime,
    displayWithDay: dayName
      ? `${dayName} - ${validDate} (⏰ ${safeTime})`
      : `${validDate} (⏰ ${safeTime})`,
    dayAndTime: dayName ? `${dayName} • ⏰ ${safeTime}` : `⏰ ${safeTime}`,
  };
}

window.formatVisitDateTime = formatVisitDateTime;

function getDoctorCallTarget(doc) {
  if (!doc) return 4;
  const docClass = (doc.class || "A").toUpperCase();
  if (docClass === "HOSPITAL" || doc.type === "hospital" || doc.type === "Hospital") {
    return 6;
  }

  const allLines = (window.store && window.store.productLines && typeof window.store.productLines.getAll === "function"
    ? window.store.productLines.getAll()
    : (window.MASTER_DATA && window.MASTER_DATA.productLines)) || [];
  let targetFreq = null;

  // 1. Direct lineId on doctor
  let lineId = doc.lineId || (doc.lineIds && doc.lineIds[0]);

  const allUsersForTarget = (window.store && window.store.users && typeof window.store.users.getAll === "function"
    ? window.store.users.getAll()
    : (window.MASTER_DATA && window.MASTER_DATA.users)) || [];

  // 2. Line via assigned rep
  if (!lineId && doc.repId) {
    const rep = allUsersForTarget.find((u) => u.id === doc.repId);
    if (rep) {
      lineId = (rep.lineIds && rep.lineIds[0]) || rep.lineId;
    }
  }

  // 3. Line via territory/area assignment if rep is not directly set
  if (!lineId && (doc.areaId || doc.area)) {
    const allAreas = (window.store && window.store.areas && typeof window.store.areas.getAll === "function"
      ? window.store.areas.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.areas)) || [];
    const area = allAreas.find((a) => a.id === doc.areaId || a.name === doc.area);
    if (area) {
      if (area.lineId) {
        lineId = area.lineId;
      } else if (area.repId) {
        const rep = allUsersForTarget.find((u) => u.id === area.repId);
        if (rep) {
          lineId = (rep.lineIds && rep.lineIds[0]) || rep.lineId;
        }
      }
    }
  }

  if (lineId) {
    const line = allLines.find((l) => l.id === lineId);
    if (line && line.callFrequency) {
      if (docClass === "A" && line.callFrequency.classA !== undefined) {
        targetFreq = Number(line.callFrequency.classA);
      } else if (docClass === "B" && line.callFrequency.classB !== undefined) {
        targetFreq = Number(line.callFrequency.classB);
      } else if (docClass === "C" && line.callFrequency.classC !== undefined) {
        targetFreq = Number(line.callFrequency.classC);
      }
    }
  }

  if (targetFreq === null && allLines.length > 0 && allLines[0].callFrequency) {
    const defaultFreq = allLines[0].callFrequency;
    if (docClass === "A" && defaultFreq.classA !== undefined) targetFreq = Number(defaultFreq.classA);
    else if (docClass === "B" && defaultFreq.classB !== undefined) targetFreq = Number(defaultFreq.classB);
    else if (docClass === "C" && defaultFreq.classC !== undefined) targetFreq = Number(defaultFreq.classC);
  }

  if (targetFreq === null) {
    targetFreq = docClass === "A" ? 4 : (docClass === "B" ? 3 : 1);
  }
  return targetFreq;
}
window.getDoctorCallTarget = getDoctorCallTarget;

function isPlannedVisitExpired(dateStr) {
  if (!dateStr) return false;
  const expiryDays = (typeof window.getPlannedVisitExpiryDays === "function")
    ? window.getPlannedVisitExpiryDays()
    : 7;
  const parts = String(dateStr).split("T")[0].split("-");
  const now = (typeof window.getSystemDate === "function" && window.getSystemDate()) || new Date();
  if (parts.length !== 3) {
    const planDate = new Date(dateStr);
    return (now.getTime() - planDate.getTime()) / (1000 * 3600 * 24) > expiryDays;
  }
  const planDateMidnight = new Date(
    parseInt(parts[0], 10),
    parseInt(parts[1], 10) - 1,
    parseInt(parts[2], 10),
    0, 0, 0, 0
  );
  const todayMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0, 0, 0, 0
  );
  const diffDays = (todayMidnight.getTime() - planDateMidnight.getTime()) / (1000 * 3600 * 24);
  return diffDays > expiryDays;
}
window.isPlannedVisitExpired = isPlannedVisitExpired;

// ============================================================================
// Section 3.4a: Shared Core Utilities (Single Source of Truth)
// ============================================================================
/**
 * Hashes a plaintext password string using Web Crypto SHA-256 with fallback.
 * @param {string} str - Plaintext password to hash.
 * @returns {Promise<string>} Hexadecimal SHA-256 hash or fallback hash.
 */
function _sha256FallbackHex(input) {
  const utf8 = unescape(encodeURIComponent(String(input)));
  const words = [];
  for (let i = 0; i < utf8.length; i++) {
    words[i >> 2] |= utf8.charCodeAt(i) << (24 - (i % 4) * 8);
  }
  const bitLen = utf8.length * 8;
  words[bitLen >> 5] |= 0x80 << (24 - (bitLen % 32));
  words[(((bitLen + 64) >> 9) << 4) + 15] = bitLen;

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const W = new Array(64);
  const rotr = (n, x) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < words.length; i += 16) {
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      if (t < 16) {
        W[t] = words[i + t] | 0;
      } else {
        const s0 = rotr(7, W[t - 15]) ^ rotr(18, W[t - 15]) ^ (W[t - 15] >>> 3);
        const s1 = rotr(17, W[t - 2]) ^ rotr(19, W[t - 2]) ^ (W[t - 2] >>> 10);
        W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
      }
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) | 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0;
      d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("");
}

async function hashPassword(str) {
  if (typeof window !== "undefined" && window.crypto && window.crypto.subtle) {
    try {
      const encoder = new TextEncoder();
      const data = encoder.encode(str);
      const hashBuffer = await window.crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch (e) {}
  }
  return _sha256FallbackHex(str);
}
window.hashPassword = hashPassword;

/**
 * Which half of the day a half-day leave takes off: 'am' or 'pm'.
 * A leave with no side recorded predates the field, and the app has always treated a
 * half day as the afternoon, so that is what it answers for them.
 */
function getLeaveHalfDaySide(leave, settings) {
  // The two sides are am and pm. morning and afternoon are accepted on read because a
  // few older paths and the holiday code speak that way.
  const normalize = (value) => {
    const v = String(value || '').trim().toLowerCase();
    if (v === 'am' || v === 'morning' || v === 'first') return 'am';
    if (v === 'pm' || v === 'afternoon' || v === 'second') return 'pm';
    return '';
  };
  const fromLeave = normalize(leave && (leave.halfDaySide || leave.halfDayPart || leave.part));
  if (fromLeave) return fromLeave;
  // A leave with no side recorded predates the field: it follows the company's own
  // half-day setting, the same order a half holiday uses, and the afternoon after that.
  const cfg = settings || ((window.store && window.store.companySettings && typeof window.store.companySettings.get === 'function')
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings)) || {};
  const fromCompany = normalize(cfg.halfDayPart || cfg.halfDayOffPart);
  if (fromCompany) return fromCompany;
  return 'pm';
}
window.getLeaveHalfDaySide = getLeaveHalfDaySide;

/**
 * The leave-day rules, under one name no page script can shadow by declaring a
 * function of its own. js/leaves.js calls through this object.
 */
window.PharmaLeaveRules = {
  daysInYear: getLeaveDaysInYear,
  daysInRange: getLeaveDaysInRange,
  halfDaySide: getLeaveHalfDaySide,
};

/**
 * How many of a leave's days fall inside a date range.
 * A leave that sits wholly inside the range keeps the day count it was approved with.
 * Only a leave that crosses the boundary - one that starts in December and ends in
 * January, say - is measured day by day, so each year is charged its own share
 * instead of the whole leave landing in the year it started in.
 * The rest-day rules mirror resolveLeaveDays in leaves.js, which is not loaded on
 * every page that reads a leave balance.
 */
function getLeaveDaysInRange(leave, fromStr, toStr) {
  if (!leave) return 0;
  const start = String(leave.startDate || leave.endDate || "").slice(0, 10);
  const end = String(leave.endDate || leave.startDate || "").slice(0, 10);
  const from = String(fromStr || "").slice(0, 10);
  const to = String(toStr || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return 0;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return 0;
  const recorded = parseFloat(leave.days);
  const approvedDays = Number.isFinite(recorded) && recorded > 0 ? recorded : null;
  if (start >= from && end <= to) {
    if (approvedDays === null) return 1;
    // A holiday declared retroactively refunds the balance (Marco, 2026-12-30).
    // Only the holiday overlap is refunded; the approved count otherwise stands.
    const isHalf = leave.isHalfDay === true || String(leave.dayDuration || "").toLowerCase() === "half";
    const companySettings = (window.store && window.store.companySettings)
      ? window.store.companySettings.get()
      : (window.MASTER_DATA && window.MASTER_DATA.companySettings) || {};
    const secDay = companySettings.secondaryWeekendDay || (companySettings.isThursdayWeekend ? "thursday" : "none");
    const secMode = companySettings.secondaryWeekendMode || "full_day";
    let holidays = (window.store && window.store.publicHolidays && typeof window.store.publicHolidays.getAll === "function")
      ? window.store.publicHolidays.getAll()
      : (window.MASTER_DATA && window.MASTER_DATA.publicHolidays) || [];
    if (!Array.isArray(holidays)) holidays = [];
    let refund = 0;
    for (const h of holidays) {
      const d = typeof h === "string" ? h.slice(0, 10) : String((h && h.date) || "").slice(0, 10);
      if (!d || d < start || d > end) continue;
      const dow = new Date(d + "T00:00:00").getDay();
      const isSecondary = (secDay === "saturday" && dow === 6) || (secDay === "thursday" && dow === 4);
      const base = (dow === 5 || (isSecondary && secMode === "full_day")) ? 0 : isSecondary ? 0.5 : 1;
      const holidayValue = (h && typeof h === "object" && String(h.duration || "").toLowerCase() === "half") ? 0.5 : 0;
      refund += isHalf ? (holidayValue === 0 && base > 0 ? 0.5 : 0) : Math.max(0, base - holidayValue);
    }
    return Math.max(0, approvedDays - refund);
  }
  const spanStart = start > from ? start : from;
  const spanEnd = end < to ? end : to;
  if (spanStart > spanEnd) return 0;
  const counted = countLeaveWorkingDays(spanStart, spanEnd);
  return approvedDays !== null ? Math.min(counted, approvedDays) : counted;
}

function countLeaveWorkingDays(startStr, endStr) {
  const companySettings = (window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings) || {};
  const secDay = companySettings.secondaryWeekendDay || (companySettings.isThursdayWeekend ? "thursday" : "none");
  const secMode = companySettings.secondaryWeekendMode || "full_day";
  let publicHolidays = (window.store && window.store.publicHolidays && typeof window.store.publicHolidays.getAll === "function")
    ? window.store.publicHolidays.getAll()
    : (window.MASTER_DATA && window.MASTER_DATA.publicHolidays) || [];
  if (!Array.isArray(publicHolidays)) publicHolidays = [];

  const cur = new Date(startStr + "T00:00:00");
  const endD = new Date(endStr + "T00:00:00");
  if (isNaN(cur.getTime()) || isNaN(endD.getTime())) return 0;

  let count = 0;
  let guard = 0;
  while (cur <= endD && guard < 366) {
    guard++;
    const dateStr = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, "0")}-${String(cur.getDate()).padStart(2, "0")}`;
    const dayOfWeek = cur.getDay(); // 0: Sun, 1: Mon, ..., 4: Thu, 5: Fri, 6: Sat
    const isSecondary = (secDay === "saturday" && dayOfWeek === 6) || (secDay === "thursday" && dayOfWeek === 4);
    const holidayMatch = publicHolidays.find((h) => (typeof h === "string" ? h : h && h.date) === dateStr);
    if (dayOfWeek === 5) {
      // Friday rest day — a half holiday falling on it deducts nothing
    } else if (isSecondary && secMode === "full_day") {
      // Second rest day, same rule
    } else if (holidayMatch) {
      if (typeof holidayMatch === "object" && holidayMatch.duration === "half") count += 0.5;
    } else if (isSecondary) {
      if (secMode !== "full_day") count += 0.5;
    } else {
      count += 1;
    }
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}

/**
 * Days of a leave that belong to a given year, or null when the record carries no
 * usable dates and so cannot be placed in any year.
 */
function getLeaveDaysInYear(leave, year) {
  const yearStr = String(year || "");
  if (!/^\d{4}$/.test(yearStr) || !leave) return null;
  const start = String(leave.startDate || leave.endDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  return getLeaveDaysInRange(leave, `${yearStr}-01-01`, `${yearStr}-12-31`);
}

/**
 * Dynamically computes employee rollover balance from previous year based on companySettings.
 * @param {string} userId - Employee ID.
 * @param {number} [targetYear] - Target year to compute rollover for.
 * @returns {object} Rollover summary and balances.
 */
function getEmployeeLeaveRollover(userId, targetYear) {
  const companySettings = (window.store && window.store.companySettings)
    ? window.store.companySettings.get()
    : (window.MASTER_DATA && window.MASTER_DATA.companySettings) || {};

  if (companySettings.allowLeaveRollover === false) {
    return {
      initialCarriedOver: 0,
      consumedFromRollover: 0,
      remainingRollover: 0,
      carriedOver: 0,
      isValid: false,
      isExpired: false,
      expiryDate: null,
      maxCap: 0,
      graceMonths: 0,
      consumedFromNewAnnual: 0,
    };
  }

  const allUsers = (window.store && window.store.users && typeof window.store.users.getAll === "function"
    ? window.store.users.getAll()
    : (window.MASTER_DATA && window.MASTER_DATA.users)) || [];
  const userObj = allUsers.find((u) => u.id === userId) || {};
  const userBalance = userObj.leaveBalance || {};
  const annualTotal = userBalance.annual !== undefined ? Number(userBalance.annual) : 21;

  const currentYear = targetYear || (window.getSystemDate ? window.getSystemDate() : new Date()).getFullYear();
  const prevYearStr = String(currentYear - 1);
  const currentYearStr = String(currentYear);
  const _aNow = (window.getSystemDate && window.getSystemDate()) || new Date();
  const todayStr = (typeof window.getSystemTodayStr === "function")
    ? window.getSystemTodayStr()
    : `${_aNow.getFullYear()}-${String(_aNow.getMonth() + 1).padStart(2, "0")}-${String(_aNow.getDate()).padStart(2, "0")}`;

  const allLeaves = (window.store && window.store.leaves
    ? window.store.leaves.getAll()
    : (window.MASTER_DATA && window.MASTER_DATA.leaves)) || (typeof demoLeaves !== "undefined" ? demoLeaves : []) || [];

  let prevYearUsed = 0;
  allLeaves.forEach((l) => {
    if (l.userId === userId && l.status === "approved" && l.type === "annual" && l.startDate) {
      // Only the days that actually fall in the previous year are charged to it
      const daysInPrevYear = getLeaveDaysInYear(l, prevYearStr);
      if (daysInPrevYear) prevYearUsed += daysInPrevYear;
    }
  });

  // Hired in (or after) the target year: there is no previous year to carry from
  const hireYear = Number(String(userObj.hireDate || "").slice(0, 4)) || 0;
  const leftover = hireYear >= currentYear ? 0 : Math.max(0, annualTotal - prevYearUsed);
  const maxCap = companySettings.leaveRolloverMaxDays !== undefined ? Number(companySettings.leaveRolloverMaxDays) : 5;
  const initialCarriedOver = maxCap > 0 ? Math.min(leftover, maxCap) : leftover;

  const graceMonths = Number(companySettings.leaveRolloverGraceMonths) || 3;
  let expiryDate = `${currentYear}-03-31`;
  if (graceMonths === 1) expiryDate = `${currentYear}-01-31`;
  else if (graceMonths === 3) expiryDate = `${currentYear}-03-31`;
  else if (graceMonths === 6) expiryDate = `${currentYear}-06-30`;
  else if (graceMonths === 12) expiryDate = `${currentYear}-12-31`;

  let gracePeriodApprovedTaken = 0;
  let postGraceApprovedTaken = 0;
  allLeaves.forEach((l) => {
    if (l.userId === userId && l.status === "approved" && l.type === "annual" && l.startDate) {
      const daysThisYear = getLeaveDaysInYear(l, currentYearStr);
      if (!daysThisYear) return;
      // Classify the days, not the leave: one that crosses the expiry date has days
      // on both sides of it
      const daysInGrace = Math.min(getLeaveDaysInRange(l, `${currentYearStr}-01-01`, expiryDate), daysThisYear);
      gracePeriodApprovedTaken += daysInGrace;
      postGraceApprovedTaken += Math.max(0, daysThisYear - daysInGrace);
    }
  });

  const consumedFromRollover = Math.min(initialCarriedOver, gracePeriodApprovedTaken);
  const remainingRollover = Math.max(0, initialCarriedOver - consumedFromRollover);
  const consumedFromNewAnnual = Math.max(0, gracePeriodApprovedTaken - initialCarriedOver) + postGraceApprovedTaken;

  const isValid = initialCarriedOver > 0 && todayStr <= expiryDate;
  const isExpired = remainingRollover > 0 && todayStr > expiryDate;

  return {
    initialCarriedOver,
    consumedFromRollover,
    remainingRollover,
    carriedOver: remainingRollover,
    isValid,
    isExpired,
    expiryDate,
    maxCap,
    graceMonths,
    consumedFromNewAnnual,
  };
}
window.getEmployeeLeaveRollover = getEmployeeLeaveRollover;
window.getLeaveDaysInRange = getLeaveDaysInRange;
window.getLeaveDaysInYear = getLeaveDaysInYear;

/**
 * Resolves the District Manager ID assigned to an area directly or via its representative.
 * @param {object} area - Area data object.
 * @param {Array} [allUsers] - Array of all users for relationship resolution.
 * @returns {string|null} District Manager user ID or null.
 */
function getAreaManagerId(area, allUsers = []) {
  try {
    if (!area) return null;
    if (area.dmId) return area.dmId;
    if (area.districtManagerId) return area.districtManagerId;
    if (area.managerId) return area.managerId;

    const userList = (Array.isArray(allUsers) && allUsers.length > 0)
      ? allUsers
      : ((window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || []);

    // Check if any DM directly has this area in their assigned areaIds or areaId
    const dmWithArea = userList.find((u) => {
      const r = normalizeRole(u.role);
      return (r === "district_manager" || r === "dm") &&
        ((Array.isArray(u.areaIds) && u.areaIds.includes(area.id)) || u.areaId === area.id);
    });
    if (dmWithArea) return dmWithArea.id;

    if (area.repId) {
      const rep = userList.find((u) => u.id === area.repId);
      if (rep && (rep.dmId || rep.managerId)) return rep.dmId || rep.managerId;
    }

    const areaNameLower = String(area.name || "").toLowerCase().trim();

    const allDocs = (window.MASTER_DATA && window.MASTER_DATA.doctors) || [];
    // Name match must respect line: same area name exists per line.
    const sameLine = (x) => !x.lineId || !area.lineId || x.lineId === area.lineId;
    const docWithRep = allDocs.find((d) => (d.areaId === area.id || (d.area && String(d.area).toLowerCase().trim() === areaNameLower && sameLine(d))) && d.repId);
    if (docWithRep) {
      const docRep = userList.find((u) => u.id === docWithRep.repId);
      if (docRep && (docRep.dmId || docRep.managerId)) return docRep.dmId || docRep.managerId;
    }

    const allSales = (window.store && window.store.distributorSales ? window.store.distributorSales.getAll() : (window.MASTER_DATA && window.MASTER_DATA.sales) || []);
    const saleWithDm = allSales.find((s) => (s.areaId === area.id || (s.area && String(s.area).toLowerCase().trim() === areaNameLower && sameLine(s))) && s.dmId);
    if (saleWithDm) return saleWithDm.dmId;

    if (area.lineId) {
      const dmsInLine = userList.filter((u) =>
        normalizeRole(u.role) === "district_manager" &&
        ((u.lineIds && u.lineIds.includes(area.lineId)) || u.lineId === area.lineId)
      );
      const lmsInLine = userList.filter((u) =>
        normalizeRole(u.role) === "line_manager" &&
        ((u.lineIds && u.lineIds.includes(area.lineId)) || u.lineId === area.lineId)
      );
      if (dmsInLine.length === 1 && lmsInLine.length <= 1) {
        return dmsInLine[0].id;
      }
    }

    return null;
  } catch (err) {
    return null;
  }
}
window.getAreaManagerId = getAreaManagerId;
window.__appGetAreaManagerId = getAreaManagerId;

/**
 * Checks whether an area (especially a vacant territory) is strictly assigned/managed by a specific DM.
 * @param {object} area - Area object
 * @param {string} dmId - District Manager ID
 * @param {Array} [allUsers] - Optional user list
 * @returns {boolean}
 */
function isAreaManagedByDm(area, dmId, allUsers = []) {
  if (!area || !dmId) return false;
  if (area.dmId === dmId || area.districtManagerId === dmId) return true;
  const userList = (Array.isArray(allUsers) && allUsers.length > 0)
    ? allUsers
    : ((window.store && window.store.users ? window.store.users.getAll() : null) || (window.MASTER_DATA && window.MASTER_DATA.users) || []);
  const dm = userList.find((u) => u.id === dmId);
  if (dm) {
    if (Array.isArray(dm.areaIds) && dm.areaIds.includes(area.id)) return true;
    if (dm.areaId && dm.areaId === area.id) return true;
  }
  const mgrId = getAreaManagerId(area, userList);
  if (mgrId === dmId) return true;
  return false;
}
window.isAreaManagedByDm = isAreaManagedByDm;

/**
 * Retrieves the DM accompaniment schedule mapping from local cache.
 * @param {string} dmId - District Manager ID.
 * @returns {object} Map of accompaniment schedule entries by date.
 */
function getDmAccompanimentSchedule(dmId) {
  try {
    const cloudMap = (window.MASTER_DATA && window.MASTER_DATA.dmAccompaniments && typeof window.MASTER_DATA.dmAccompaniments === "object")
      ? window.MASTER_DATA.dmAccompaniments[dmId]
      : null;
    const raw = localStorage.getItem("pharma_dm_accompaniments");
    const parsed = raw ? JSON.parse(raw) : null;
    const localMap = parsed && parsed[dmId] && typeof parsed[dmId] === "object" ? parsed[dmId] : null;
    const merged = Object.assign({}, cloudMap || {}, localMap || {});
    if (Object.keys(merged).length > 0) {
      let changed = false;
      Object.keys(merged).forEach((dateStr) => {
        if (typeof isPlannedVisitExpired === "function" && isPlannedVisitExpired(dateStr)) {
          delete merged[dateStr];
          if (localMap && Object.prototype.hasOwnProperty.call(localMap, dateStr)) {
            delete localMap[dateStr];
            changed = true;
          }
        }
      });
      if (changed && parsed) {
        try {
          localStorage.setItem("pharma_dm_accompaniments", JSON.stringify(parsed));
        } catch (err) {}
      }
      return merged;
    }
  } catch (e) {}
  return {};
}
window.getDmAccompanimentSchedule = getDmAccompanimentSchedule;

// ============================================================================
// In-page confirmation modal (shared)
// Native confirm() can be auto-cancelled by the browser/automation without
// ever showing, which silently aborts the action. pharmaConfirm renders its
// own modal (no Bootstrap dependency: several pages do not load it) and
// resolves true only when the confirm button is pressed. Overlay click,
// Escape, and the cancel button all resolve false, so destructive actions
// fail closed. Calls are queued so two confirms never stack.
// ============================================================================
let _pharmaConfirmActive = false;
const _pharmaConfirmWaiting = [];
function pharmaConfirm(message, options = {}) {
  if (_pharmaConfirmActive) {
    return new Promise((resolve) => _pharmaConfirmWaiting.push({ message, options, resolve }));
  }
  _pharmaConfirmActive = true;
  const run = () => new Promise((resolve) => {
    if (typeof document === "undefined" || !document.body || typeof document.createElement !== "function") {
      resolve(false);
      return;
    }
    const overlay = document.createElement("div");
    overlay.className = "pharma-confirm-overlay";
    overlay.setAttribute("role", "alertdialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.style.cssText = "position:fixed;inset:0;z-index:20000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,0.55);";
    const card = document.createElement("div");
    card.style.cssText = "background:var(--surface-card,#ffffff);color:var(--text-primary,#1e293b);border-radius:14px;box-shadow:var(--shadow-modal,0 20px 45px rgba(0,0,0,0.18));max-width:480px;width:100%;padding:20px;max-height:90vh;overflow:auto;";
    const title = document.createElement("div");
    title.textContent = options.title || "Are you sure?";
    title.style.cssText = "font-weight:700;font-size:1.05rem;margin-bottom:10px;";
    const body = document.createElement("p");
    body.textContent = String(message == null ? "" : message);
    body.style.cssText = "margin:0 0 18px;white-space:pre-line;word-break:break-word;";
    const footer = document.createElement("div");
    footer.style.cssText = "display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = options.cancelText || "Cancel";
    cancelBtn.style.cssText = "border:1px solid var(--border-color,#dee2e6);background:var(--surface-subtle,#f8fafc);color:var(--text-primary,#1e293b);border-radius:10px;padding:8px 16px;font-weight:600;cursor:pointer;";
    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.textContent = options.confirmText || "Confirm";
    const confirmBg = options.danger === false ? "var(--primary,#0d6efd)" : "var(--danger,#dc3545)";
    confirmBtn.style.cssText = `border:1px solid ${confirmBg};background:${confirmBg};color:#ffffff;border-radius:10px;padding:8px 16px;font-weight:600;cursor:pointer;`;
    footer.appendChild(cancelBtn);
    footer.appendChild(confirmBtn);
    card.appendChild(title);
    card.appendChild(body);
    card.appendChild(footer);
    overlay.appendChild(card);
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); done(false); }
    };
    confirmBtn.addEventListener("click", () => done(true));
    cancelBtn.addEventListener("click", () => done(false));
    overlay.addEventListener("click", (e) => { if (e.target === overlay) done(false); });
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(overlay);
    cancelBtn.focus();
  });
  return run().then((value) => {
    _pharmaConfirmActive = false;
    const next = _pharmaConfirmWaiting.shift();
    if (next) pharmaConfirm(next.message, next.options).then(next.resolve);
    return value;
  });
}
window.pharmaConfirm = pharmaConfirm;

// Notify whoever a pending plan is waiting on (Plans Review stage approver).
// Walks the owner's manager chain; vacant DM falls to the LM above.
window.notifyPlanApprover = function (visit, actor) {
  try {
    if (!visit || visit.status !== "pending_approval" || typeof window.addWorkflowNotification !== "function") return;
    const users = (window.store && window.store.users ? window.store.users.getAll() : null) ||
      (window.MASTER_DATA && window.MASTER_DATA.users) || [];
    const byId = new Map(users.map((u) => [u.id, u]));
    const owner = byId.get(visit.repId);
    if (!owner) return;
    const roleOf = (u) => (window.normalizeRole ? window.normalizeRole(u.role) : String(u.role || "").toLowerCase());
    const active = (u) => u && u.isActive !== false && String(u.status || "Active").toLowerCase() === "active";
    const ancestors = [];
    let cur = owner;
    const seen = new Set([owner.id]);
    while (cur) {
      const parentId = cur.dmId || cur.managerId;
      if (!parentId || seen.has(parentId)) break;
      seen.add(parentId);
      cur = byId.get(parentId);
      if (cur) ancestors.push(cur);
    }
    const stage = visit.planStage || "dm";
    let targets = [];
    if (stage === "admin") targets = users.filter((u) => roleOf(u) === "admin" && active(u));
    else if (stage === "dm") {
      const dm = ancestors.find((u) => roleOf(u) === "district_manager" && active(u));
      targets = dm ? [dm] : ancestors.filter((u) => roleOf(u) === "line_manager" && active(u)).slice(0, 1);
    } else if (stage === "lm") targets = ancestors.filter((u) => roleOf(u) === "line_manager" && active(u)).slice(0, 1);
    else if (stage === "bu") targets = ancestors.filter((u) => roleOf(u) === "business_unit" && active(u)).slice(0, 1);
    targets.forEach((t) => {
      if (actor && t.id === actor.id) return;
      window.addWorkflowNotification({
        id: `plan_pending_${visit.id}_${stage}_${t.id}`,
        userId: t.id,
        type: "plan_approval",
        title: "Plan Pending Your Approval",
        message: `${owner.name}'s visit plan (${visit.doctorName || "visit"} on ${visit.date || ""}) is waiting for your ${stage.toUpperCase()} approval in Plans Review.`,
        link: "plans-review.html",
        badgeClass: "bg-warning",
        actorName: actor ? actor.name : owner.name,
        action: "pending_approval",
      });
    });
  } catch (e) {}
};
