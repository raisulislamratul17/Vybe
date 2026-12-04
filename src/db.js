const { databaseUrl } = require("./config");

const { Pool } = require("pg");

function normalizeConnectionString(value) {
  if (!value) return value;

  try {
    const url = new URL(value);
    url.searchParams.delete("sslmode");
    return url.toString();
  } catch {
    return value;
  }
}

const connectionString = normalizeConnectionString(
  process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || databaseUrl,
);

const poolOptions = {
  max: Number(process.env.DATABASE_POOL_SIZE || 5),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000,
};

if (connectionString) {
  poolOptions.connectionString = connectionString;
  // Supabase terminates TLS with a certificate chain that node-postgres does
  // not trust by default. Encryption stays enabled; only verification is off.
  poolOptions.ssl = { rejectUnauthorized: false };
}

const pool = new Pool(poolOptions);

pool.on("error", (error) => {
  console.error("[DB] Postgres pool error:", error.message);
});

const schemaStatements = [
  `create table if not exists documents (
    collection text not null,
    id text not null,
    data jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (collection, id)
  )`,
  `create index if not exists documents_collection_idx on documents (collection)`,
  `create index if not exists documents_data_gin on documents using gin (data jsonb_path_ops)`,
  `create unique index if not exists documents_unique_guild on documents (collection, (data->>'Guild'))
    where collection in ('prefix', 'autoreconnect', 'logs', 'setup')`,
  `create unique index if not exists documents_unique_user on documents (collection, (data->>'userId'))
    where collection in ('blacklist', 'liked', 'playlist', 'userpreferences')`,
  `create unique index if not exists documents_unique_guildid on documents (collection, (data->>'guildId'))
    where collection in ('autorole', 'vcstatus', 'voicerole')`,
  `create unique index if not exists documents_unique_ignorechannel on documents (collection, (data->>'guildId'), (data->>'channelId'))
    where collection = 'ignorechannel'`,
  `create unique index if not exists documents_unique_noprefix on documents (collection, (data->>'userId'), (data->>'guildId'))
    where collection = 'noprefix'`,
];

async function ensureSchema() {
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [1448301125]);
    for (const statement of schemaStatements) {
      await client.query(statement);
    }
  } finally {
    await client.query("select pg_advisory_unlock($1)", [1448301125]).catch(() => {});
    client.release();
  }
}

async function ping() {
  await pool.query("select 1");
}

function getDatabaseName() {
  if (!connectionString) return "Supabase Postgres";
  try {
    return new URL(connectionString).pathname.replace(/^\//, "") || "postgres";
  } catch {
    return "Supabase Postgres";
  }
}

module.exports = {
  pool,
  query: (text, params) => pool.query(text, params),
  ensureSchema,
  ping,
  getDatabaseName,
};
