// D1 is a Workers runtime binding. Rust supplies parameterized SQL and arguments.
export async function query(db, sql, args) {
  const {results} = await db.prepare(sql).bind(...JSON.parse(args)).all();
  return JSON.stringify(results);
}
