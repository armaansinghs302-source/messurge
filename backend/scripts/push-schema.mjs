import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import pg from 'pg';

const { Client } = pg;

function buildPgConfig(rawUrl) {
  if (!rawUrl) {
    throw new Error('DATABASE_URL is missing in .env');
  }
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';

  const requestedSslMode = parsed.searchParams.get('sslmode');
  parsed.searchParams.delete('sslmode');
  parsed.searchParams.delete('uselibpqcompat');

  const useSsl = !isLocal || (requestedSslMode !== null && requestedSslMode !== 'disable');

  let ssl = false;
  if (useSsl) {
    const caPath = process.env.DATABASE_CA_CERT;
    if (caPath && fs.existsSync(caPath)) {
      ssl = { ca: fs.readFileSync(caPath, 'utf8'), rejectUnauthorized: true };
    } else {
      ssl = { rejectUnauthorized: false };
    }
  }

  return {
    connectionString: parsed.toString(),
    ssl,
    connectionTimeoutMillis: 15_000,
  };
}

function stripComments(source) {
  let out = '';
  let inStr = false;
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === '"') inStr = false;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function extractBalancedAttr(text, attrName) {
  const idx = text.indexOf(attrName + '(');
  if (idx === -1) return null;
  let depth = 0;
  const start = idx + attrName.length + 1;
  for (let i = start - 1; i < text.length; i++) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i).trim();
    }
  }
  return null;
}

function mapSqlType(fieldType, isList, attrs, enums) {
  const defaultArg = extractBalancedAttr(attrs, '@default');
  if (defaultArg === 'autoincrement()') {
    return fieldType === 'BigInt' ? 'BIGSERIAL' : 'SERIAL';
  }

  const varcharMatch = attrs.match(/@db\.VarChar\((\d+)\)/);
  let base;
  if (varcharMatch) base = `VARCHAR(${varcharMatch[1]})`;
  else if (attrs.includes('@db.Uuid')) base = 'UUID';
  else if (attrs.includes('@db.Timestamptz')) base = 'TIMESTAMPTZ';
  else if (enums.has(fieldType)) base = `"${fieldType}"`;
  else {
    switch (fieldType) {
      case 'String': base = 'TEXT'; break;
      case 'Int': base = 'INTEGER'; break;
      case 'BigInt': base = 'BIGINT'; break;
      case 'Float': base = 'DOUBLE PRECISION'; break;
      case 'Decimal': base = 'DECIMAL(65,30)'; break;
      case 'Boolean': base = 'BOOLEAN'; break;
      case 'DateTime': base = 'TIMESTAMP(3)'; break;
      case 'Json': base = 'JSONB'; break;
      case 'Bytes': base = 'BYTEA'; break;
      default: base = 'TEXT'; break;
    }
  }
  return isList ? `${base}[]` : base;
}

function mapSqlDefault(fieldType, attrs, enums) {
  const arg = extractBalancedAttr(attrs, '@default');
  if (!arg) {
    return attrs.includes('@updatedAt') ? 'DEFAULT CURRENT_TIMESTAMP' : '';
  }
  if (arg === 'autoincrement()' || arg === 'uuid()' || arg === 'cuid()' || arg.startsWith('dbgenerated(')) {
    return '';
  }
  if (arg === 'now()') return 'DEFAULT CURRENT_TIMESTAMP';
  if (arg === 'true' || arg === 'false') return `DEFAULT ${arg}`;
  if (/^-?\d+(\.\d+)?$/.test(arg)) return `DEFAULT ${arg}`;
  if (arg.startsWith('"') && arg.endsWith('"')) {
    const inner = arg.slice(1, -1).replace(/'/g, "''");
    return `DEFAULT '${inner}'`;
  }
  if (enums.has(fieldType) && /^[A-Za-z_]\w*$/.test(arg)) {
    return `DEFAULT '${arg}'::"${fieldType}"`;
  }
  return '';
}

function mapReferentialAction(action, fallback) {
  switch (action) {
    case 'Cascade': return 'CASCADE';
    case 'SetNull': return 'SET NULL';
    case 'Restrict': return 'RESTRICT';
    case 'NoAction': return 'NO ACTION';
    case 'SetDefault': return 'SET DEFAULT';
    default: return fallback;
  }
}

function parseFieldList(bracketContent) {
  return bracketContent
    .split(',')
    .map((s) => s.trim().replace(/\(.*\)$/, '').trim())
    .filter(Boolean);
}

function parsePrismaSchema(raw) {
  const clean = stripComments(raw);
  const enums = new Map();
  const rawModels = [];

  for (const m of clean.matchAll(/\benum\s+(\w+)\s*\{([\s\S]*?)\}/g)) {
    const name = m[1];
    const values = m[2]
      .split(/\r?\n/)
      .map((l) => l.trim().split(/\s+/)[0])
      .filter((v) => v && !v.startsWith('@'));
    enums.set(name, values);
  }

  for (const m of clean.matchAll(/\bmodel\s+(\w+)\s*\{([\s\S]*?)\}/g)) {
    rawModels.push({ name: m[1], body: m[2] });
  }

  const modelNames = new Set(rawModels.map((m) => m.name));
  const models = new Map();

  for (const { name, body } of rawModels) {
    const mapMatch = body.match(/@@map\("([^"]+)"\)/);
    const tableName = mapMatch ? mapMatch[1] : name;
    const columns = [];
    const fieldToCol = new Map();
    const colNullable = new Map();
    const compositeIds = [];
    const uniqueIndexes = [];
    const indexes = [];
    const foreignKeys = [];

    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;

      if (line.startsWith('@@id(')) {
        const list = line.match(/\[([^\]]+)\]/);
        if (list) compositeIds.push(...parseFieldList(list[1]));
        continue;
      }
      if (line.startsWith('@@unique(')) {
        const list = line.match(/\[([^\]]+)\]/);
        if (list) uniqueIndexes.push(parseFieldList(list[1]));
        continue;
      }
      if (line.startsWith('@@index(')) {
        const list = line.match(/\[([^\]]+)\]/);
        if (list) indexes.push(parseFieldList(list[1]));
        continue;
      }
      if (line.startsWith('@@')) continue;

      const fm = line.match(/^(\w+)\s+([A-Za-z_]\w*)(\[\])?(\?)?(.*)$/);
      if (!fm) continue;

      const [, fieldName, fieldType, listTok, optTok, attrs] = fm;
      const isList = Boolean(listTok);
      const isOptional = Boolean(optTok);

      if (modelNames.has(fieldType)) {
        const relArg = extractBalancedAttr(attrs, '@relation');
        if (relArg) {
          const fieldsM = relArg.match(/fields\s*:\s*\[([^\]]+)\]/);
          const refsM = relArg.match(/references\s*:\s*\[([^\]]+)\]/);
          if (fieldsM && refsM) {
            const onDelM = relArg.match(/onDelete\s*:\s*(\w+)/);
            const onUpdM = relArg.match(/onUpdate\s*:\s*(\w+)/);
            foreignKeys.push({
              targetModel: fieldType,
              fields: parseFieldList(fieldsM[1]),
              references: parseFieldList(refsM[1]),
              onDelete: onDelM ? onDelM[1] : null,
              onUpdate: onUpdM ? onUpdM[1] : null,
            });
          }
        }
        continue;
      }

      const colMapM = attrs.match(/@map\("([^"]+)"\)/);
      const colName = colMapM ? colMapM[1] : fieldName;
      fieldToCol.set(fieldName, colName);
      colNullable.set(colName, isOptional);

      const sqlType = mapSqlType(fieldType, isList, attrs, enums);
      const sqlDefault = mapSqlDefault(fieldType, attrs, enums);
      const isId = /(?:^|\s)@id(?:\s|$|\()/.test(attrs);
      const isUnique = /(?:^|\s)@unique(?:\s|$|\()/.test(attrs);

      columns.push({
        colName,
        sqlType,
        notNull: !isOptional,
        sqlDefault,
        isId,
        isUnique,
      });
    }

    models.set(name, {
      name,
      tableName,
      columns,
      fieldToCol,
      colNullable,
      compositeIds,
      uniqueIndexes,
      indexes,
      foreignKeys,
    });
  }

  return { enums, models };
}

async function main() {
  const schemaPath = path.resolve('prisma/schema.prisma');
  const rlsPath = path.resolve('prisma/rls-lockdown.sql');

  const rawSchema = fs.readFileSync(schemaPath, 'utf8');
  const { enums, models } = parsePrismaSchema(rawSchema);

  const client = new Client(buildPgConfig(process.env.DATABASE_URL));
  await client.connect();
  console.log('[push-schema] Connected to PostgreSQL via DATABASE_URL');

  try {
    // 1. Enums
    for (const [enumName, values] of enums) {
      const valueList = values.map((v) => `'${v.replace(/'/g, "''")}'`).join(', ');
      await client.query(`
        DO $$ BEGIN
          CREATE TYPE "${enumName}" AS ENUM (${valueList});
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
      `);
      for (const v of values) {
        await client.query(
          `ALTER TYPE "${enumName}" ADD VALUE IF NOT EXISTS '${v.replace(/'/g, "''")}';`
        );
      }
    }
    console.log(`[push-schema] Ensured ${enums.size} enums`);

    // 2. Tables & Columns
    for (const model of models.values()) {
      const defs = model.columns.map((c) => {
        const parts = [`"${c.colName}"`, c.sqlType];
        if (c.notNull) parts.push('NOT NULL');
        if (c.sqlDefault) parts.push(c.sqlDefault);
        if (c.isId && model.compositeIds.length === 0) parts.push('PRIMARY KEY');
        if (c.isUnique) parts.push('UNIQUE');
        return parts.join(' ');
      });

      if (model.compositeIds.length > 0) {
        const pkCols = model.compositeIds
          .map((f) => `"${model.fieldToCol.get(f) ?? f}"`)
          .join(', ');
        defs.push(`PRIMARY KEY (${pkCols})`);
      }

      await client.query(
        `CREATE TABLE IF NOT EXISTS public."${model.tableName}" (\n  ${defs.join(',\n  ')}\n);`
      );

      // Ensure any newly added columns exist on pre-existing tables
      for (const c of model.columns) {
        const parts = [`"${c.colName}"`, c.sqlType];
        if (c.sqlDefault) parts.push(c.sqlDefault);
        await client.query(
          `ALTER TABLE public."${model.tableName}" ADD COLUMN IF NOT EXISTS ${parts.join(' ')};`
        );
      }
    }
    console.log(`[push-schema] Ensured ${models.size} tables`);

    // 3. Indexes & Unique constraints
    let idxCount = 0;
    for (const model of models.values()) {
      for (const fields of model.uniqueIndexes) {
        const cols = fields.map((f) => model.fieldToCol.get(f) ?? f);
        const idxName = `${model.tableName}_${cols.join('_')}_key`.slice(0, 60);
        await client.query(
          `CREATE UNIQUE INDEX IF NOT EXISTS "${idxName}" ON public."${model.tableName}" (${cols.map((c) => `"${c}"`).join(', ')});`
        );
        idxCount += 1;
      }

      for (const fields of model.indexes) {
        const cols = fields.map((f) => model.fieldToCol.get(f) ?? f);
        const idxName = `${model.tableName}_${cols.join('_')}_idx`.slice(0, 60);
        await client.query(
          `CREATE INDEX IF NOT EXISTS "${idxName}" ON public."${model.tableName}" (${cols.map((c) => `"${c}"`).join(', ')});`
        );
        idxCount += 1;
      }
    }
    console.log(`[push-schema] Ensured ${idxCount} indexes`);

    // 4. Foreign Keys
    let fkCount = 0;
    for (const model of models.values()) {
      for (const fk of model.foreignKeys) {
        const target = models.get(fk.targetModel);
        if (!target) continue;
        const srcCols = fk.fields.map((f) => model.fieldToCol.get(f) ?? f);
        const refCols = fk.references.map((f) => target.fieldToCol.get(f) ?? f);
        const fkName = `${model.tableName}_${srcCols.join('_')}_fkey`.slice(0, 60);
        const anyNullable = srcCols.some((c) => model.colNullable.get(c));
        const onDelete = mapReferentialAction(
          fk.onDelete,
          anyNullable ? 'SET NULL' : 'RESTRICT'
        );
        const onUpdate = mapReferentialAction(fk.onUpdate, 'CASCADE');

        await client.query(`
          DO $$ BEGIN
            ALTER TABLE public."${model.tableName}"
              ADD CONSTRAINT "${fkName}"
              FOREIGN KEY (${srcCols.map((c) => `"${c}"`).join(', ')})
              REFERENCES public."${target.tableName}" (${refCols.map((c) => `"${c}"`).join(', ')})
              ON DELETE ${onDelete} ON UPDATE ${onUpdate};
          EXCEPTION WHEN duplicate_object THEN NULL;
          END $$;
        `);
        fkCount += 1;
      }
    }
    console.log(`[push-schema] Ensured ${fkCount} foreign keys`);

    // 5. Supabase RLS Lockdown & Ledger Immutability
    if (fs.existsSync(rlsPath)) {
      const rlsSql = fs.readFileSync(rlsPath, 'utf8');
      await client.query(rlsSql);
      console.log('[push-schema] Applied prisma/rls-lockdown.sql');
    }

    console.log('[push-schema] Done!');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('[push-schema] Failed:', err.message || err);
  process.exit(1);
});
