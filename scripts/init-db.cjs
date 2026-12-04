const { pool, ensureSchema, getDatabaseName } = require("../src/db");

async function main() {
  await ensureSchema();
  const result = await pool.query("select count(*)::int as count from documents");
  console.log(`Supabase Postgres ready (${getDatabaseName()}). documents rows: ${result.rows[0].count}`);
}

main()
  .catch((error) => {
    console.error(`Database initialization failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end().catch(() => {}));
