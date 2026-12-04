/**
 * Upgrade all 109 seeded areas (area_seed_*) in Supabase PostgreSQL + app_state('master_data')
 * to real official Egypt IMS Bricks from js/egypt-bricks-data.js (CRM_IMS_MASTER_BRICKS).
 */
require('dotenv').config();
global.window = {};
require('../../js/egypt-bricks-data.js');
const { pool } = require('../src/config/db');

const SECTOR_CODE_PREFIX = {
  Cairo: 'CAI', Giza: 'GZA', Qalyubia: 'QLY', Alex: 'ALX',
  Beheira: 'BHR', KafrElSheikh: 'KFS', Gharbia: 'GHB', Menoufia: 'MNF',
  Dakahlia: 'DKH', Sharkia: 'SHK', Canal: 'CNL', BeniSuef: 'BSF',
  Minya: 'MNY', Assiut: 'AST', Sohag: 'SHG', UpperSouth: 'UPR'
};

function formatBrickCode(b) {
  const prefix = SECTOR_CODE_PREFIX[b.sector] || 'EGY';
  return b.imsCode ? `${prefix}-${b.imsCode}` : b.id;
}

async function run() {
  const bricks = window.CRM_IMS_MASTER_BRICKS || [];
  if (bricks.length < 109) {
    throw new Error(`Expected >= 109 CRM_IMS_MASTER_BRICKS, found ${bricks.length}`);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const stRes = await client.query(`SELECT payload FROM app_state WHERE key = 'master_data' LIMIT 1`);
    const master = (stRes.rows[0] && stRes.rows[0].payload) ? stRes.rows[0].payload : {};
    const areas = Array.isArray(master.areas) ? master.areas : [];

    // Spread each line across different bricks cleanly (each line gets ~13-14 distinct bricks, zero overlap within a line)
    const perLineIdx = new Map();
    let upgraded = 0;

    for (const a of areas) {
      if (!a || !String(a.id).startsWith('area_seed_')) continue;
      const lineKey = String(a.lineId || 'default');
      const idxInLine = perLineIdx.get(lineKey) || 0;
      perLineIdx.set(lineKey, idxInLine + 1);

      // Offset by line hash so different lines also span the whole 152-brick catalog
      const lineMatch = lineKey.match(/(\d+)$/);
      const lineNum = lineMatch ? Number(lineMatch[1]) : 0;
      const brick = bricks[(idxInLine + (lineNum * 17)) % bricks.length];

      a.name = brick.crmCode;
      a.nameAr = brick.crmCode;
      a.code = formatBrickCode(brick);
      a.sector = brick.sector || null;
      a.bricks = [brick.name];

      await client.query(
        `UPDATE territories SET name = $1, code = $2, bricks = $3::jsonb WHERE id = $4`,
        [a.name, a.code, JSON.stringify(a.bricks), a.id]
      );
      upgraded++;
    }

    // Also update rep.area cached string if present on users[]
    const areaMap = new Map(areas.map((a) => [String(a.id), a]));
    for (const u of master.users || []) {
      if (u && u.areaId && areaMap.has(String(u.areaId))) {
        const a = areaMap.get(String(u.areaId));
        if (String(a.id).startsWith('area_seed_')) {
          u.area = a.name;
        }
      }
    }

    await client.query(
      `UPDATE app_state SET payload = $1::jsonb, updated_at = NOW(), updated_by = 'upgrade-ims-bricks' WHERE key = 'master_data'`,
      [JSON.stringify(master)]
    );

    await client.query('COMMIT');
    console.log('IMS_UPGRADE_OK:', {
      upgradedSeedAreas: upgraded,
      totalAreas: areas.length,
      sampleUpgraded: areas.filter((a) => String(a.id).startsWith('area_seed_')).slice(0, 5).map((a) => ({
        id: a.id, name: a.name, code: a.code, bricks: a.bricks
      }))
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
  console.error('IMS_UPGRADE_ERR:', e);
  process.exit(1);
});
