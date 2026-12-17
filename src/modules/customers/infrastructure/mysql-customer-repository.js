import { isDuplicateKeyError } from '../../../shared/db/mysql.js';

const CUSTOMER_COLUMNS = 'id, channel, external_id, full_name, phone, address';

const PROFILE_COLUMNS = {
  fullName: 'full_name',
  phone: 'phone',
  address: 'address',
};

export function mapCustomerRow(row) {
  return {
    id: row.id,
    channel: row.channel,
    externalId: row.external_id,
    fullName: row.full_name,
    phone: row.phone,
    address: row.address,
  };
}

export function createMysqlCustomerRepository(db) {
  async function selectOne(whereClause, params) {
    const [rows] = await db.execute(
      `SELECT ${CUSTOMER_COLUMNS} FROM customers WHERE ${whereClause}`,
      params,
    );
    return rows.length > 0 ? mapCustomerRow(rows[0]) : null;
  }

  function findByChannelAndExternalId(channel, externalId) {
    return selectOne('channel = ? AND external_id = ?', [channel, externalId]);
  }

  // Crea el cliente si no existe; ante una inserción concurrente devuelve el existente.
  async function findOrCreate({ channel, externalId }) {
    const existing = await findByChannelAndExternalId(channel, externalId);
    if (existing) return { customer: existing, created: false };

    try {
      await db.execute('INSERT INTO customers (channel, external_id) VALUES (?, ?)', [
        channel,
        externalId,
      ]);
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
      // Lectura con bloqueo para ver la fila confirmada aun dentro de una transacción.
      const customer = await selectOne('channel = ? AND external_id = ? FOR SHARE', [
        channel,
        externalId,
      ]);
      return { customer, created: false };
    }

    return { customer: await findByChannelAndExternalId(channel, externalId), created: true };
  }

  // Actualiza solo los campos presentes; null limpia el valor.
  async function updateProfile(id, profile) {
    const fields = Object.keys(PROFILE_COLUMNS).filter((field) => profile[field] !== undefined);

    if (fields.length > 0) {
      const assignments = fields.map((field) => `${PROFILE_COLUMNS[field]} = ?`).join(', ');
      await db.execute(`UPDATE customers SET ${assignments} WHERE id = ?`, [
        ...fields.map((field) => profile[field]),
        id,
      ]);
    }

    return selectOne('id = ?', [id]);
  }

  return { findByChannelAndExternalId, findOrCreate, updateProfile };
}
