/**
 * Seed 8 Product Lines + 150 Users (GM, BU, LM, DM, Medical Rep, HR) + 112 Territories
 * directly into Supabase PostgreSQL and app_state('master_data') — zero frontend hardcoding.
 */
require('dotenv').config();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { pool } = require('../src/config/db');

const FIRST_NAMES = [
  'Ahmed', 'Mohamed', 'Mahmoud', 'Omar', 'Youssef', 'Karim', 'Tarek', 'Hossam', 'Mostafa', 'Khaled',
  'Amr', 'Sherif', 'Wael', 'Ramy', 'Bassem', 'Nour', 'Sara', 'Mariam', 'Heba', 'Dina',
  'Mona', 'Salma', 'Yasmine', 'Nada', 'Noha', 'Rania', 'Aya', 'Passant', 'Eman', 'Farah'
];
const LAST_NAMES = [
  'Hassan', 'Ibrahim', 'Mansour', 'El-Sayed', 'Farouk', 'Nabil', 'Adel', 'Samir', 'Fathy', 'Zaki',
  'Gamal', 'Lotfy', 'Shawky', 'Kamel', 'Metwally', 'Helmy', 'Ezzat', 'Sabry', 'Rashad', 'Soliman'
];

const LINE_DEFS = [
  { id: 'line_seed_01', name: 'CardioVascular Line', nameAr: 'خط القلب والأوعية الدموية', products: ['CardioPlus 10mg', 'VasoNorm 5mg', 'AtorvaCare 20mg', 'Bisoprol 5mg'] },
  { id: 'line_seed_02', name: 'Diabetes & Endo Line', nameAr: 'خط السكر والغدد الصماء', products: ['GlucoGuard 1000mg', 'SitaCare 100mg', 'EmpaFlow 10mg', 'ThyroBalance 50mcg'] },
  { id: 'line_seed_03', name: 'CNS & Neuro Line', nameAr: 'خط المخ والأعصاب', products: ['NeuroCalm 50mg', 'PregabaCare 75mg', 'CephaRelief 500mg', 'SomniRest 10mg'] },
  { id: 'line_seed_04', name: 'Respiratory Care Line', nameAr: 'خط الجهاز التنفسي', products: ['BronchoEase 200mcg', 'MonteluCare 10mg', 'SinusClear Spray', 'PulmoVent Syrup'] },
  { id: 'line_seed_05', name: 'Gastro & Hepatic Line', nameAr: 'خط الجهاز الهضمي والكبد', products: ['PantoGuard 40mg', 'HepatoShield 140mg', 'SpasmoFree 135mg', 'ProBioFlora Caps'] },
  { id: 'line_seed_06', name: 'Ortho & Pain Line', nameAr: 'خط العظام والمسكنات', products: ['CeleCare 200mg', 'OsteoFlex Forte', 'MyoRelax 4mg', 'DicloFast Gel'] },
  { id: 'line_seed_07', name: 'Derma & Aesthetic Line', nameAr: 'خط الجلدية والتجميل', products: ['DermaGlow Cream', 'Acnexis Gel', 'SeraHydrate Lotion', 'SunShield SPF50'] },
  { id: 'line_seed_08', name: 'Anti-Infectives Line', nameAr: 'خط المضادات الحيوية', products: ['AugmaCare 1g', 'AzithroMax 500mg', 'LevoCure 500mg', 'CefoPrime 1g'] }
];

const REGIONS = [
  { city: 'Nasr City', code: 'CAI' }, { city: 'Heliopolis', code: 'CAI' }, { city: 'Maadi', code: 'CAI' },
  { city: 'New Cairo', code: 'CAI' }, { city: 'Shoubra', code: 'CAI' }, { city: 'Zamalek', code: 'CAI' },
  { city: 'Dokki', code: 'GZA' }, { city: 'Mohandessin', code: 'GZA' }, { city: 'Haram', code: 'GZA' },
  { city: '6th October', code: 'GZA' }, { city: 'Sheikh Zayed', code: 'GZA' }, { city: 'Smouha', code: 'ALX' },
  { city: 'Sidi Gaber', code: 'ALX' }, { city: 'Miami', code: 'ALX' }, { city: 'Mansoura', code: 'DKH' },
  { city: 'Tanta', code: 'GHR' }, { city: 'Zagazig', code: 'SHK' }, { city: 'Banha', code: 'QLY' },
  { city: 'Assiut', code: 'AST' }, { city: 'Minya', code: 'MNY' }, { city: 'Sohag', code: 'SHG' },
  { city: 'Ismailia', code: 'ISM' }, { city: 'Port Said', code: 'PTS' }, { city: 'Suez', code: 'SUZ' }
];

function fullName(idx) {
  const f = FIRST_NAMES[idx % FIRST_NAMES.length];
  const l = LAST_NAMES[Math.floor(idx / FIRST_NAMES.length) % LAST_NAMES.length];
  return `${f} ${l}`;
}

async function run() {
  // This script writes ~150 accounts straight into whatever DATABASE_URL
  // points at. Require an explicit opt-in so it can never run against
  // production by accident, and never bake a known password into the repo.
  if (process.env.SEED_CONFIRM !== 'yes-seed-150-org') {
    throw new Error('Refusing to seed: set SEED_CONFIRM=yes-seed-150-org to confirm the target database.');
  }
  const seedPassword = process.env.SEED_PASSWORD || crypto.randomBytes(12).toString('base64url');
  const passwordHash = await bcrypt.hash(seedPassword, 10);
  console.log(`Seed accounts password (shown once, change on first login): ${seedPassword}`);
  const defaultLeave = { annual: 21, sick: 7, casual: 6, emergency: 6, unpaid: 0, maternity: 90 };

  const newUsers = [];
  const newLines = [];
  const newAreas = [];
  let empSeq = 1;
  const nextId = () => `u_seed_${String(empSeq).padStart(3, '0')}`;
  const nextCode = () => `EMP-S${String(empSeq++).padStart(3, '0')}`;

  // 1. 1 GM
  const gmId = nextId();
  newUsers.push({
    id: gmId,
    name: 'Dr. Tarek El-Masry (GM)',
    nameAr: 'د. طارق المصري',
    email: 'gm.seed@pharmacare.com',
    employeeCode: nextCode(),
    role: 'general_manager',
    title: 'General Manager',
    managerId: null,
    lineId: null,
    lineIds: LINE_DEFS.map((l) => l.id),
    areaId: null,
    areaIds: [],
    productIds: [],
    phone: '+201009000001',
    hireDate: '2020-01-15',
    status: 'Active',
    mustChangePassword: true,
    leaveBalance: defaultLeave
  });

  // 2. 2 BU Heads (4 lines each)
  const buUsers = [0, 1].map((bIdx) => {
    const id = nextId();
    const linesSlice = LINE_DEFS.slice(bIdx * 4, bIdx * 4 + 4).map((l) => l.id);
    const u = {
      id,
      name: `${fullName(bIdx + 1)} (BU${bIdx + 1})`,
      nameAr: `${fullName(bIdx + 1)}`,
      email: `bu${bIdx + 1}.seed@pharmacare.com`,
      employeeCode: nextCode(),
      role: 'business_unit',
      title: 'Business Unit Head',
      managerId: gmId,
      lineId: linesSlice[0],
      lineIds: linesSlice,
      areaId: null,
      areaIds: [],
      productIds: [],
      phone: `+20100900000${bIdx + 2}`,
      hireDate: '2021-03-01',
      status: 'Active',
      mustChangePassword: true,
      leaveBalance: defaultLeave
    };
    newUsers.push(u);
    return u;
  });

  // 3. 8 Line Managers (1 per line)
  const lmUsers = LINE_DEFS.map((line, lIdx) => {
    const id = nextId();
    const bu = buUsers[lIdx < 4 ? 0 : 1];
    const prodObjects = line.products.map((pName, pIdx) => ({
      id: `${line.id}_p${pIdx + 1}`,
      name: pName,
      price: 120 + pIdx * 45,
      target: 1500
    }));
    newLines.push({
      id: line.id,
      name: line.name,
      nameAr: line.nameAr,
      status: 'Active',
      callFrequency: { A: 3, B: 2, C: 1 },
      products: prodObjects,
      lineManagerId: id
    });
    const u = {
      id,
      name: `${fullName(lIdx + 5)} (LM-${lIdx + 1})`,
      nameAr: `${fullName(lIdx + 5)}`,
      email: `lm${lIdx + 1}.seed@pharmacare.com`,
      employeeCode: nextCode(),
      role: 'line_manager',
      title: 'Line Manager',
      managerId: bu.id,
      lineId: line.id,
      lineIds: [line.id],
      areaId: null,
      areaIds: [],
      productIds: prodObjects.map((p) => p.id),
      phone: `+2010090001${String(lIdx + 1).padStart(2, '0')}`,
      hireDate: '2022-01-10',
      status: 'Active',
      mustChangePassword: true,
      leaveBalance: defaultLeave
    };
    newUsers.push(u);
    return { user: u, line, prodObjects };
  });

  // 4. 24 District Managers (3 per line)
  const dmList = [];
  let dmSeq = 1;
  for (const { user: lm, line, prodObjects } of lmUsers) {
    for (let d = 0; d < 3; d++) {
      const id = nextId();
      const u = {
        id,
        name: `${fullName(dmSeq + 15)} (DM-${dmSeq})`,
        nameAr: `${fullName(dmSeq + 15)}`,
        email: `dm${String(dmSeq).padStart(2, '0')}.seed@pharmacare.com`,
        employeeCode: nextCode(),
        role: 'district_manager',
        title: 'District Manager',
        managerId: lm.id,
        lineId: line.id,
        lineIds: [line.id],
        areaId: null,
        areaIds: [],
        productIds: prodObjects.map((p) => p.id),
        phone: `+2010090002${String(dmSeq).padStart(2, '0')}`,
        hireDate: '2023-02-01',
        status: 'Active',
        mustChangePassword: true,
        leaveBalance: defaultLeave
      };
      newUsers.push(u);
      dmList.push({ user: u, buId: lm.managerId, line, prodObjects });
      dmSeq++;
    }
  }

  // 5. 109 Medical Reps (distributed across 24 DMs: first 13 DMs get 5 reps = 65, last 11 DMs get 4 reps = 44 -> total 109)
  let repSeq = 1;
  dmList.forEach(({ user: dm, buId, line, prodObjects }, dmIdx) => {
    const repsForDm = dmIdx < 13 ? 5 : 4;
    for (let r = 0; r < repsForDm; r++) {
      const id = nextId();
      const areaId = `area_seed_${String(repSeq).padStart(3, '0')}`;
      const reg = REGIONS[(repSeq - 1) % REGIONS.length];
      const brickCode = `${reg.code}-S${String(repSeq).padStart(2, '0')}`;
      const areaName = `${reg.city} - Brick ${Math.ceil(repSeq / REGIONS.length)}`;

      newAreas.push({
        id: areaId,
        name: areaName,
        code: brickCode,
        lineId: line.id,
        repId: id,
        dmId: dm.id,
        buId,
        bricks: [{ name: areaName, code: brickCode }]
      });

      dm.areaIds.push(areaId);
      if (!dm.areaId) dm.areaId = areaId;

      newUsers.push({
        id,
        name: `${fullName(repSeq + 40)}`,
        nameAr: `${fullName(repSeq + 40)}`,
        email: `rep${String(100 + repSeq)}.seed@pharmacare.com`,
        employeeCode: nextCode(),
        role: 'medical_rep',
        title: 'Medical Representative',
        managerId: dm.id,
        lineId: line.id,
        lineIds: [line.id],
        areaId,
        areaIds: [areaId],
        productIds: prodObjects.map((p) => p.id),
        phone: `+20101${String(500000 + repSeq)}`,
        hireDate: '2024-06-01',
        status: 'Active',
        mustChangePassword: true,
        leaveBalance: defaultLeave
      });
      repSeq++;
    }
  });

  // 6. 3 Product Managers
  for (let p = 1; p <= 3; p++) {
    const bu = buUsers[p % 2];
    newUsers.push({
      id: nextId(),
      name: `${fullName(p + 150)} (PM-${p})`,
      nameAr: `${fullName(p + 150)}`,
      email: `pm${p}.seed@pharmacare.com`,
      employeeCode: nextCode(),
      role: 'product_manager',
      title: 'Product Manager',
      managerId: bu.id,
      lineId: LINE_DEFS[p - 1].id,
      lineIds: [LINE_DEFS[p - 1].id],
      areaId: null,
      areaIds: [],
      productIds: [],
      phone: `+20100900080${p}`,
      hireDate: '2023-05-01',
      status: 'Active',
      mustChangePassword: true,
      leaveBalance: defaultLeave
    });
  }

  // 7. 3 HR Users
  for (let h = 1; h <= 3; h++) {
    newUsers.push({
      id: nextId(),
      name: `${fullName(h + 160)} (HR-${h})`,
      nameAr: `${fullName(h + 160)}`,
      email: `hr${h}.seed@pharmacare.com`,
      employeeCode: nextCode(),
      role: 'hr',
      title: 'HR Specialist',
      managerId: gmId,
      lineId: null,
      lineIds: [],
      areaId: null,
      areaIds: [],
      productIds: [],
      phone: `+20100900090${h}`,
      hireDate: '2023-09-01',
      status: 'Active',
      mustChangePassword: true,
      leaveBalance: defaultLeave
    });
  }

  console.log(`Prepared: ${newLines.length} lines, ${newUsers.length} users, ${newAreas.length} territories.`);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    for (const pl of newLines) {
      await client.query(
        `INSERT INTO product_lines (id, name, name_ar, status, call_frequency, products, line_manager_id)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, products = EXCLUDED.products, line_manager_id = EXCLUDED.line_manager_id`,
        [pl.id, pl.name, pl.nameAr, pl.status, JSON.stringify(pl.callFrequency), JSON.stringify(pl.products), null]
      );
    }

    for (const u of newUsers) {
      await client.query(
        `INSERT INTO users (id, name, name_ar, email, employee_code, password_hash, role, title, line_id, line_ids, area_id, area_ids, product_ids, phone, hire_date, status, must_change_password, leave_balance)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12::jsonb, $13::jsonb, $14, $15, $16, $17, $18::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [
          u.id, u.name, u.nameAr, u.email, u.employeeCode, passwordHash, u.role, u.title,
          u.lineId, JSON.stringify(u.lineIds), u.areaId, JSON.stringify(u.areaIds),
          JSON.stringify(u.productIds), u.phone, u.hireDate, u.status, u.mustChangePassword,
          JSON.stringify(u.leaveBalance)
        ]
      );
    }

    for (const u of newUsers) {
      if (u.managerId) {
        await client.query(`UPDATE users SET manager_id = $1 WHERE id = $2`, [u.managerId, u.id]);
      }
    }

    for (const pl of newLines) {
      await client.query(`UPDATE product_lines SET line_manager_id = $1 WHERE id = $2`, [pl.lineManagerId, pl.id]);
    }

    for (const a of newAreas) {
      await client.query(
        `INSERT INTO territories (id, name, code, line_id, rep_id, dm_id, bu_id, bricks)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
         ON CONFLICT (id) DO NOTHING`,
        [a.id, a.name, a.code, a.lineId, a.repId, a.dmId, a.buId, JSON.stringify(a.bricks)]
      );
    }

    // Merge cleanly into app_state('master_data')
    const stRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
    const master = (stRes.rows[0] && stRes.rows[0].payload) ? stRes.rows[0].payload : {};

    const mergeById = (existing = [], incoming = []) => {
      const map = new Map();
      for (const item of existing) if (item && item.id) map.set(String(item.id), item);
      for (const item of incoming) if (item && item.id && !map.has(String(item.id))) map.set(String(item.id), item);
      return Array.from(map.values());
    };

    master.productLines = mergeById(master.productLines, newLines);
    master.users = mergeById(master.users, newUsers);
    master.areas = mergeById(master.areas, newAreas);

    await client.query(
      `INSERT INTO app_state (key, payload, updated_at, updated_by)
       VALUES ('master_data', $1::jsonb, NOW(), 'seed-150-org')
       ON CONFLICT (key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW(), updated_by = EXCLUDED.updated_by`,
      [JSON.stringify(master)]
    );

    await client.query('COMMIT');
    console.log('SEED COMMITTED OK:', {
      totalUsers: master.users.length,
      totalLines: master.productLines.length,
      totalAreas: master.areas.length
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
  console.error('SEED ERROR:', e);
  process.exit(1);
});
