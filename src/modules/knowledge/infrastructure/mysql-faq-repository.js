export function mapFaqRow(row) {
  return {
    id: row.id,
    category: row.category,
    question: row.question,
    answer: row.answer,
  };
}

export function createMysqlFaqRepository(db) {
  async function findAll() {
    const [rows] = await db.execute('SELECT id, category, question, answer FROM faqs ORDER BY id');
    return rows.map(mapFaqRow);
  }

  return { findAll };
}
