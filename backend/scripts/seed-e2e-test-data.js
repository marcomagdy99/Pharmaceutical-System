/**
 * Comprehensive E2E Test Dataset Seeder (100% Backend / Supabase PostgreSQL only)
 * Populates: Doctors (40), Pharmacies (24), Hospitals (12), Visits (60: Single + Double of all types),
 * Daily Activities, Expenses (15), Commercial & Marketing & Shared Services (16),
 * Sales Budgets (all 8 seeded lines), Leaves (10), Location Requests (4).
 */
require('dotenv').config();
const { pool } = require('../src/config/db');

const SPECIALTIES = [
  'Cardiology', 'Endocrinology', 'Neurology', 'Pulmonology',
  'Gastroenterology', 'Orthopedics', 'Dermatology', 'Internal Medicine'
];

const DOC_NAMES = [
  'Dr. Khaled El-Gamal', 'Dr. Amr Shoukry', 'Dr. Hany Abdel-Rahman', 'Dr. Magdy Youssef',
  'Dr. Tamer El-Shenawy', 'Dr. Waleed Moustafa', 'Dr. Sherif El-Kady', 'Dr. Ashraf Mansour',
  'Dr. Heba El-Sayed', 'Dr. Nadia Ibrahim', 'Dr. Mona Farouk', 'Dr. Rania Nabil',
  'Dr. Sameh Lotfy', 'Dr. Ossama Zaki', 'Dr. Essam Helmy', 'Dr. Adel Rashad',
  'Dr. Karim Soliman', 'Dr. Yasser Ezzat', 'Dr. Ayman Sabry', 'Dr. Medhat Kamel'
];

const PHARM_NAMES = [
  'El-Ezaby Pharmacy', 'Seif Pharmacy', '19011 Pharmacy', 'Roshdy Pharmacy',
  'Misr Pharmacy', 'Delmar & Attalla Pharmacy', 'El-Tarshouby Pharmacy', 'Fouda Pharmacy',
  'Al-Nour Care Pharmacy', 'Cairo Med Pharmacy', 'Giza Central Pharmacy', 'Alexandria Care Pharmacy'
];

const HOSP_NAMES = [
  'Dar Al Fouad Hospital', 'Cleopatra Hospital', 'As-Salam International Hospital',
  'Saudi German Hospital', 'Andalusia Smouha Hospital', 'Al-Ganzouri Specialized Hospital',
  'Air Force Specialized Hospital', 'Nile Badrawi Hospital', 'El-Safwa Hospital',
  'Al-Hayat Medical Center', 'Delta International Hospital', 'Upper Egypt Medical Center'
];

function mergeById(existing = [], incoming = []) {
  const map = new Map();
  for (const it of existing) if (it && it.id) map.set(String(it.id), it);
  for (const it of incoming) if (it && it.id) map.set(String(it.id), it);
  return Array.from(map.values());
}

async function run() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const stRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
    const master = (stRes.rows[0] && stRes.rows[0].payload) ? stRes.rows[0].payload : {};

    const users = master.users || [];
    const lines = master.productLines || [];
    const areas = master.areas || [];

    const seededLines = lines.filter((l) => String(l.id).startsWith('line_seed_'));
    const seededReps = users.filter((u) => u.role === 'medical_rep' && String(u.id).startsWith('u_seed_'));
    const seededDms = users.filter((u) => u.role === 'district_manager' && String(u.id).startsWith('u_seed_'));
    const seededLms = users.filter((u) => u.role === 'line_manager' && String(u.id).startsWith('u_seed_'));
    const seededPms = users.filter((u) => u.role === 'product_manager' && String(u.id).startsWith('u_seed_'));
    const seededBus = users.filter((u) => u.role === 'business_unit' && String(u.id).startsWith('u_seed_'));

    if (!seededLines.length || !seededReps.length) {
      throw new Error('Seeded lines/users not found. Run seed-150-org.js first.');
    }

    const rep1 = seededReps[0]; // rep101
    const rep2 = seededReps[1]; // rep102
    const rep3 = seededReps[2]; // rep103
    const rep4 = seededReps[5]; // under dm02
    const dm1 = seededDms.find((d) => d.id === rep1.managerId) || seededDms[0];
    const lm1 = seededLms.find((l) => l.id === dm1.managerId) || seededLms[0];
    const pm1 = seededPms[0];
    const bu1 = seededBus[0];
    const bu2 = seededBus[1] || seededBus[0];

    // 1. 40 Doctors
    const newDoctors = [];
    for (let i = 0; i < 40; i++) {
      const rep = seededReps[i % Math.min(20, seededReps.length)];
      const lineIdx = seededLines.findIndex((l) => l.id === rep.lineId);
      const spec = SPECIALTIES[(lineIdx >= 0 ? lineIdx : i) % SPECIALTIES.length];
      const cls = i % 3 === 0 ? 'A' : (i % 3 === 1 ? 'B' : 'C');
      const lat = Number((30.02 + (i % 10) * 0.012).toFixed(6));
      const lng = Number((31.20 + Math.floor(i / 10) * 0.015).toFixed(6));
      newDoctors.push({
        id: `doc_e2e_${String(i + 1).padStart(3, '0')}`,
        name: `${DOC_NAMES[i % DOC_NAMES.length]} ${i >= 20 ? 'II' : ''}`.trim(),
        specialty: spec,
        class: cls,
        clinicAddress: `Building ${12 + i}, Medical Tower, Cairo`,
        areaId: rep.areaId,
        lineId: rep.lineId,
        repId: rep.id,
        phone: `+20102${String(100000 + i)}`,
        lat,
        lng,
        status: 'Active'
      });
    }

    // 2. 24 Pharmacies
    const newPharmacies = [];
    for (let i = 0; i < 24; i++) {
      const rep = seededReps[i % Math.min(16, seededReps.length)];
      newPharmacies.push({
        id: `pharm_e2e_${String(i + 1).padStart(3, '0')}`,
        name: `${PHARM_NAMES[i % PHARM_NAMES.length]} - Branch ${Math.floor(i / 12) + 1}`,
        class: i % 2 === 0 ? 'A' : 'B',
        address: `Main Street ${20 + i}, Egypt`,
        areaId: rep.areaId,
        lineId: rep.lineId,
        repId: rep.id,
        phone: `+20103${String(200000 + i)}`,
        lat: Number((30.03 + (i % 8) * 0.011).toFixed(6)),
        lng: Number((31.22 + Math.floor(i / 8) * 0.014).toFixed(6)),
        status: 'Active'
      });
    }

    // 3. 12 Hospitals
    const newHospitals = [];
    for (let i = 0; i < 12; i++) {
      const rep = seededReps[i % Math.min(12, seededReps.length)];
      newHospitals.push({
        id: `hosp_e2e_${String(i + 1).padStart(3, '0')}`,
        name: HOSP_NAMES[i % HOSP_NAMES.length],
        class: 'A',
        address: `Hospital Zone ${i + 1}, Egypt`,
        areaId: rep.areaId,
        lineId: rep.lineId,
        repId: rep.id,
        lat: Number((30.05 + (i % 6) * 0.013).toFixed(6)),
        lng: Number((31.24 + Math.floor(i / 6) * 0.018).toFixed(6)),
        status: 'Active'
      });
    }

    // 4. 60 Visits (Single + Double of EVERY role combination: Rep+DM, Rep+LM, Rep+PM, Rep+BU, DM+LM)
    const newVisits = [];
    const baseDates = [
      '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27',
      '2026-11-28', '2026-11-29', '2026-11-30'
    ];
    for (let i = 0; i < 60; i++) {
      const isPharmacy = i % 5 === 3;
      const isHospital = i % 5 === 4;
      const target = isPharmacy
        ? newPharmacies[i % newPharmacies.length]
        : (isHospital ? newHospitals[i % newHospitals.length] : newDoctors[i % newDoctors.length]);
      const targetType = isPharmacy ? 'pharmacy' : (isHospital ? 'hospital' : 'doctor');
      const rep = seededReps.find((r) => r.id === target.repId) || rep1;
      const repDm = seededDms.find((d) => d.id === rep.managerId) || dm1;
      const repLm = seededLms.find((l) => l.id === repDm.managerId) || lm1;
      const repBu = seededBus.find((b) => b.id === repLm.managerId) || bu1;
      const lineObj = seededLines.find((l) => l.id === rep.lineId) || seededLines[0];
      const prods = (lineObj.products || []).slice(0, 2);

      // Assign visitType & companion across all double combinations
      let visitType = 'single';
      let doubleWithUserId = null;
      let doubleWithUserName = null;
      let actorRepId = rep.id;

      if (i % 6 === 1) {
        visitType = 'double';
        doubleWithUserId = repDm.id;
        doubleWithUserName = repDm.name;
      } else if (i % 6 === 2) {
        visitType = 'double';
        doubleWithUserId = repLm.id;
        doubleWithUserName = repLm.name;
      } else if (i % 6 === 3) {
        visitType = 'double';
        doubleWithUserId = pm1.id;
        doubleWithUserName = pm1.name;
      } else if (i % 6 === 4) {
        visitType = 'double';
        doubleWithUserId = repBu.id;
        doubleWithUserName = repBu.name;
      } else if (i % 12 === 5) {
        // DM + LM joint visit
        actorRepId = repDm.id;
        visitType = 'double';
        doubleWithUserId = repLm.id;
        doubleWithUserName = repLm.name;
      }

      const dateStr = baseDates[i % baseDates.length];
      const isFuture = dateStr >= '2026-11-28';
      const status = isFuture ? 'planned' : 'completed';
      const period = i % 2 === 0 ? 'AM' : 'PM';
      const gpsStatus = status === 'completed' ? (i % 11 === 0 ? 'out_of_range' : 'verified') : 'unverified';
      const dist = gpsStatus === 'verified' ? 35 + (i % 90) : (gpsStatus === 'out_of_range' ? 680 : null);

      newVisits.push({
        id: `vis_e2e_${String(i + 1).padStart(3, '0')}`,
        repId: actorRepId,
        doctorId: target.id,
        targetType,
        doctorName: target.name,
        lineId: rep.lineId,
        areaId: rep.areaId,
        date: dateStr,
        time: period === 'AM' ? '10:30' : '18:15',
        period,
        visitType,
        doubleWithUserId,
        doubleWithUserName,
        status,
        gpsStatus,
        deviceLat: target.lat,
        deviceLng: target.lng,
        targetLat: target.lat,
        targetLng: target.lng,
        distanceMeters: dist,
        products: prods.map((p) => p.name),
        productIds: prods.map((p) => p.id),
        comment: visitType === 'double'
          ? `Joint field visit (${doubleWithUserName}) — strong product feedback.`
          : 'Routine detailing call completed smoothly.'
      });
    }

    // 5. Daily Activities (_activitiesByUser)
    const actsByUser = Object.assign({}, master._activitiesByUser || {});
    const actSamples = [
      { uid: rep1.id, date: '2026-11-25', AM: { type: 'office_day', notes: 'Weekly CRM & call plan update', updatedAt: '2026-11-25T09:00:00Z' } },
      { uid: rep2.id, date: '2026-11-26', AM: { type: 'training', notes: 'CardioPlus clinical refresher', updatedAt: '2026-11-26T10:00:00Z' } },
      { uid: dm1.id, date: '2026-11-25', PM: { type: 'meeting', notes: 'District monthly cycle review', updatedAt: '2026-11-25T16:00:00Z' } },
      { uid: lm1.id, date: '2026-11-26', AM: { type: 'conference', notes: 'Egyptian Cardiology Society symposium', updatedAt: '2026-11-26T11:00:00Z' } },
      { uid: pm1.id, date: '2026-11-27', AM: { type: 'meeting', notes: 'Q4 Marketing campaign launch alignment', updatedAt: '2026-11-27T10:00:00Z' } }
    ];
    for (const a of actSamples) {
      if (!actsByUser[a.uid]) actsByUser[a.uid] = {};
      actsByUser[a.uid][a.date] = Object.assign({}, actsByUser[a.uid][a.date] || {}, a.AM ? { AM: a.AM } : {}, a.PM ? { PM: a.PM } : {});
    }

    // 6. 15 Expenses across roles & statuses
    const expStatuses = ['pending_dm', 'pending_lm', 'pending_bu', 'pending_hr', 'approved', 'disbursed', 'rejected'];
    const expCats = ['Fuel & Mileage', 'Transportation', 'Hotel & Accommodation', 'Meals & Per Diem', 'Tolls & Parking'];
    const newExpenses = [];
    for (let i = 0; i < 15; i++) {
      const requester = i < 9 ? seededReps[i] : (i < 12 ? seededDms[i - 9] : (i < 14 ? seededLms[i - 12] : pm1));
      const st = expStatuses[i % expStatuses.length];
      newExpenses.push({
        id: `exp_e2e_${String(i + 1).padStart(3, '0')}`,
        userId: requester.id,
        requesterId: requester.id,
        requesterName: requester.name,
        lineId: requester.lineId,
        areaId: requester.areaId,
        category: expCats[i % expCats.length],
        amount: 250 + i * 180,
        date: `2026-11-${String(12 + (i % 15)).padStart(2, '0')}`,
        status: st,
        notes: `Field expense claim #${i + 1} (${expCats[i % expCats.length]})`,
        createdAt: '2026-11-25T12:00:00Z',
        history: [{ action: 'submitted', at: '2026-11-25T12:00:00Z', by: requester.id, role: requester.role }]
      });
    }

    // 7. 16 Services (Commercial/Sales + Marketing + Shared multi-line)
    const srvStatuses = ['pending_dm', 'pending_lm', 'pending_bu', 'approved', 'rejected'];
    const newServices = [];
    for (let i = 0; i < 16; i++) {
      const isMkt = i % 2 === 1;
      const isShared = i === 14 || i === 15;
      const requester = isMkt ? (i % 4 === 1 ? pm1 : seededReps[i % 8]) : seededReps[i % 10];
      const targetDoc = newDoctors[i % newDoctors.length];
      const lineA = seededLines[i % seededLines.length];
      const lineB = seededLines[(i + 1) % seededLines.length];
      const cost = isMkt ? (3500 + i * 500) : (1200 + i * 300);
      const shares = isShared ? [
        { lineId: lineA.id, lineName: lineA.name, sharePercent: 60, shareAmount: Math.round(cost * 0.6) },
        { lineId: lineB.id, lineName: lineB.name, sharePercent: 40, shareAmount: Math.round(cost * 0.4) }
      ] : [];

      newServices.push({
        id: `srv_e2e_${String(i + 1).padStart(3, '0')}`,
        userId: requester.id,
        requesterId: requester.id,
        requesterName: requester.name,
        department: isMkt ? 'marketing' : 'sales',
        lineId: lineA.id,
        areaId: targetDoc.areaId,
        targetType: 'doctor',
        targetId: targetDoc.id,
        targetName: targetDoc.name,
        category: isMkt ? 'Scientific Symposium' : 'Clinic Support',
        title: isShared
          ? `Shared Multi-Line ${isMkt ? 'Medical Conference' : 'Hospital Activity'} #${i + 1}`
          : (isMkt ? `Marketing Scientific Event #${i + 1}` : `Commercial Support Request #${i + 1}`),
        cost,
        date: `2026-11-${String(10 + (i % 16)).padStart(2, '0')}`,
        isShared,
        shares,
        status: srvStatuses[i % srvStatuses.length],
        notes: isMkt ? 'Marketing scientific activity aligned with Q4 brand plan.' : 'Commercial territory support request.',
        createdAt: '2026-11-25T14:00:00Z',
        history: [{ action: 'submitted', at: '2026-11-25T14:00:00Z', by: requester.id, role: requester.role }]
      });
    }

    // 8. Sales & Marketing Budgets for all 8 seeded lines
    const salesBudgets = Object.assign({}, master.salesBudgets || {});
    for (let i = 0; i < seededLines.length; i++) {
      const line = seededLines[i];
      const total = 200000 + i * 25000;
      const lm = seededLms.find((u) => u.lineId === line.id);
      const dms = seededDms.filter((u) => u.lineId === line.id);
      const reps = seededReps.filter((u) => u.lineId === line.id);

      const lmAllocations = {};
      if (lm) lmAllocations[lm.id] = Math.round(total * 0.85);

      const dmAllocations = {};
      const perDm = dms.length ? Math.floor((total * 0.8) / dms.length) : 0;
      for (const d of dms) dmAllocations[d.id] = perDm;

      const repAllocations = {};
      const perRep = reps.length ? Math.floor((total * 0.7) / reps.length) : 0;
      for (const r of reps) repAllocations[r.id] = perRep;

      salesBudgets[line.id] = {
        totalBudget: total,
        marketingBudget: Math.round(total * 0.4),
        lmAllocations,
        dmAllocations,
        repAllocations,
        auditLog: [{ timestamp: '2026-11-25T10:00:00Z', actorId: bu1.id, targetId: line.id, targetType: 'line_total', oldValue: 0, newValue: total }]
      };
    }

    // 9. 10 Leaves across statuses
    const newLeaves = [];
    const leaveTypes = ['annual', 'sick', 'casual'];
    const leaveStatuses = ['pending', 'approved', 'rejected'];
    for (let i = 0; i < 10; i++) {
      const emp = i < 7 ? seededReps[i] : seededDms[i - 7];
      const st = leaveStatuses[i % leaveStatuses.length];
      newLeaves.push({
        id: `lv_e2e_${String(i + 1).padStart(3, '0')}`,
        userId: emp.id,
        userName: emp.name,
        type: leaveTypes[i % leaveTypes.length],
        dayDuration: 'full',
        days: 1 + (i % 3),
        startDate: `2026-12-${String(1 + i).padStart(2, '0')}`,
        endDate: `2026-12-${String(1 + i + (i % 3)).padStart(2, '0')}`,
        reason: `Planned ${leaveTypes[i % leaveTypes.length]} leave request #${i + 1}`,
        status: st,
        approvals: {
          dm: { status: st === 'approved' ? 'approved' : (st === 'rejected' ? 'rejected' : 'pending') },
          lm: { status: st === 'approved' ? 'approved' : 'pending' },
          hr: { status: st === 'approved' ? 'approved' : 'pending' }
        },
        createdAt: '2026-11-25T11:00:00Z'
      });
    }

    // 10. 4 Location Requests
    const newLocReqs = [0, 1, 2, 3].map((i) => ({
      id: `loc_e2e_${String(i + 1).padStart(3, '0')}`,
      accountType: 'doctor',
      accountId: newDoctors[i].id,
      accountName: newDoctors[i].name,
      requesterId: newDoctors[i].repId,
      lineId: newDoctors[i].lineId,
      areaId: newDoctors[i].areaId,
      oldLat: newDoctors[i].lat,
      oldLng: newDoctors[i].lng,
      newLat: Number((newDoctors[i].lat + 0.002).toFixed(6)),
      newLng: Number((newDoctors[i].lng + 0.002).toFixed(6)),
      reason: 'Clinic moved to adjacent medical building.',
      status: i === 0 ? 'pending_dm' : (i === 1 ? 'pending_lm' : 'approved'),
      createdAt: '2026-11-26T09:00:00Z'
    }));

    // Insert into normalized PostgreSQL tables (doctors, pharmacies, hospitals, visits, leaves, expenses, services)
    for (const d of newDoctors) {
      await client.query(
        `INSERT INTO doctors (id, name, specialty, class, clinic_address, area_id, line_id, rep_id, lat, lng)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
        [d.id, d.name, d.specialty, d.class, d.clinicAddress, d.areaId, d.lineId, d.repId, d.lat, d.lng]
      );
    }
    for (const p of newPharmacies) {
      await client.query(
        `INSERT INTO pharmacies (id, name, address, area_id, line_id, rep_id, lat, lng)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
        [p.id, p.name, p.address, p.areaId, p.lineId, p.repId, p.lat, p.lng]
      );
    }
    for (const h of newHospitals) {
      await client.query(
        `INSERT INTO hospitals (id, name, address, area_id, line_id, rep_id, lat, lng)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
        [h.id, h.name, h.address, h.areaId, h.lineId, h.repId, h.lat, h.lng]
      );
    }
    for (const v of newVisits) {
      await client.query(
        `INSERT INTO visits (id, rep_id, doctor_id, target_type, doctor_name, line_id, area_id, visit_date, visit_time, period, visit_type, double_with_user_id, status, gps_status, device_lat, device_lng, target_lat, target_lng, distance_meters, products, product_ids, comment)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21::jsonb,$22)
         ON CONFLICT (id) DO NOTHING`,
        [
          v.id, v.repId, v.targetType === 'doctor' ? v.doctorId : null, v.targetType, v.doctorName,
          v.lineId, v.areaId, v.date, v.time, v.period, v.visitType, v.doubleWithUserId,
          v.status, v.gpsStatus, v.deviceLat, v.deviceLng, v.targetLat, v.targetLng, v.distanceMeters,
          JSON.stringify(v.products), JSON.stringify(v.productIds), v.comment
        ]
      );
    }
    for (const l of newLeaves) {
      await client.query(
        `INSERT INTO leaves (id, user_id, type, day_duration, days, start_date, end_date, reason, status, approvals)
         VALUES ($1,$2,$3,$4,$5,$6::date,$7::date,$8,$9,$10::jsonb) ON CONFLICT (id) DO NOTHING`,
        [l.id, l.userId, l.type, l.dayDuration, l.days, l.startDate, l.endDate, l.reason, l.status, JSON.stringify(l.approvals)]
      );
    }
    for (const e of newExpenses) {
      await client.query(
        `INSERT INTO expenses (id, requester_id, line_id, area_id, category, amount, expense_date, status, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8,$9) ON CONFLICT (id) DO NOTHING`,
        [e.id, e.requesterId, e.lineId, e.areaId, e.category, e.amount, e.date, e.status, e.notes]
      );
    }
    for (const s of newServices) {
      await client.query(
        `INSERT INTO services (id, requester_id, department, line_id, area_id, target_type, target_id, target_name, category, title, cost, service_date, is_shared, status, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::date,$13,$14,$15) ON CONFLICT (id) DO NOTHING`,
        [s.id, s.requesterId, s.department, s.lineId, s.areaId, s.targetType, s.targetId, s.targetName, s.category, s.title, s.cost, s.date, s.isShared, s.status, s.notes]
      );
    }

    // Merge into app_state('master_data')
    master.doctors = mergeById(master.doctors, newDoctors);
    master.pharmacies = mergeById(master.pharmacies, newPharmacies);
    master.hospitals = mergeById(master.hospitals, newHospitals);
    master.visits = mergeById(master.visits, newVisits);
    master.leaves = mergeById(master.leaves, newLeaves);
    master.expenses = mergeById(master.expenses, newExpenses);
    master.services = mergeById(master.services, newServices);
    master.accountLocationRequests = mergeById(master.accountLocationRequests, newLocReqs);
    master._activitiesByUser = actsByUser;
    master.salesBudgets = salesBudgets;

    await client.query(
      `UPDATE app_state SET payload = $1::jsonb, updated_at = NOW(), updated_by = 'seed-e2e-test-data' WHERE key = 'master_data'`,
      [JSON.stringify(master)]
    );

    await client.query('COMMIT');
    console.log('E2E_SEED_OK:', {
      doctors: master.doctors.length,
      pharmacies: master.pharmacies.length,
      hospitals: master.hospitals.length,
      visits: master.visits.length,
      doubleVisits: master.visits.filter((v) => v.visitType === 'double').length,
      leaves: master.leaves.length,
      expenses: master.expenses.length,
      services: master.services.length,
      budgetsLines: Object.keys(master.salesBudgets).length,
      activityUsers: Object.keys(master._activitiesByUser).length,
      locationRequests: master.accountLocationRequests.length
    });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((e) => {
  console.error('E2E_SEED_ERR:', e);
  process.exit(1);
});
