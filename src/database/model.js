const crypto = require("crypto");
const { pool } = require("../db");

const registry = new Map();
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T/;

function cloneValue(value) {
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(cloneValue);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = cloneValue(item);
    return out;
  }
  return value;
}

function applyDefaults(defaults, data) {
  const out = {};
  for (const [key, value] of Object.entries(defaults || {})) {
    out[key] = typeof value === "function" ? value() : cloneValue(value);
  }
  for (const [key, value] of Object.entries(data || {})) {
    out[key] = cloneValue(value);
  }
  return out;
}

function toPlain(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toPlain);
  if (typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value)) {
      const item = value[key];
      if (typeof item === "function" || typeof item === "symbol") continue;
      out[key] = toPlain(item);
    }
    return out;
  }
  return value;
}

function toComparable(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string" && ISO_DATE.test(value)) {
    const timestamp = Date.parse(value);
    if (!Number.isNaN(timestamp)) return timestamp;
  }
  return value;
}

function deepEqual(left, right) {
  if (left === right) return true;
  if (left === null || right === null || left === undefined || right === undefined) return false;
  if (typeof left !== typeof right || typeof left !== "object") return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => deepEqual(left[key], right[key]));
}

function valueEquals(actual, expected) {
  if (expected === null || expected === undefined) return actual === null || actual === undefined;
  if (actual === null || actual === undefined) return false;
  if (expected instanceof Date) return toComparable(actual) === expected.getTime();
  if (typeof expected === "object") return deepEqual(actual, expected);
  return actual === expected;
}

function getPath(value, path) {
  if (!path.includes(".")) return value?.[path];
  return path.split(".").reduce((current, key) => (current == null ? undefined : current[key]), value);
}

function matchesValue(actual, expected) {
  if (expected instanceof RegExp) return typeof actual === "string" && expected.test(actual);
  if (expected && typeof expected === "object" && !Array.isArray(expected)) {
    const keys = Object.keys(expected);
    const operators = keys.filter((key) => key.startsWith("$"));
    if (!operators.length) return valueEquals(actual, expected);

    for (const operator of operators) {
      const operand = expected[operator];
      switch (operator) {
        case "$in":
          if (!Array.isArray(operand) || !operand.some((item) => valueEquals(actual, item))) return false;
          break;
        case "$nin":
          if (Array.isArray(operand) && operand.some((item) => valueEquals(actual, item))) return false;
          break;
        case "$ne":
          if (valueEquals(actual, operand)) return false;
          break;
        case "$exists":
          if (Boolean(operand) !== (actual !== undefined)) return false;
          break;
        case "$gt":
          if (!(toComparable(actual) > toComparable(operand))) return false;
          break;
        case "$gte":
          if (!(toComparable(actual) >= toComparable(operand))) return false;
          break;
        case "$lt":
          if (!(toComparable(actual) < toComparable(operand))) return false;
          break;
        case "$lte":
          if (!(toComparable(actual) <= toComparable(operand))) return false;
          break;
        case "$regex": {
          const pattern = operand instanceof RegExp ? operand : new RegExp(operand, expected.$options || "");
          if (typeof actual !== "string" || !pattern.test(actual)) return false;
          break;
        }
        case "$elemMatch":
          if (!Array.isArray(actual) || !actual.some((item) => matchesFilter(item, operand))) return false;
          break;
        case "$size":
          if (!Array.isArray(actual) || actual.length !== operand) return false;
          break;
        default:
          return false;
      }
    }
    return true;
  }
  return valueEquals(actual, expected);
}

function matchesFilter(document, filter) {
  for (const [key, expected] of Object.entries(filter || {})) {
    if (key === "$or") {
      if (!Array.isArray(expected) || !expected.some((item) => matchesFilter(document, item))) return false;
      continue;
    }
    if (key === "$and") {
      if (!Array.isArray(expected) || !expected.every((item) => matchesFilter(document, item))) return false;
      continue;
    }
    if (key === "$nor") {
      if (Array.isArray(expected) && expected.some((item) => matchesFilter(document, item))) return false;
      continue;
    }
    if (key.startsWith("$")) continue;
    if (!matchesValue(getPath(document, key), expected)) return false;
  }
  return true;
}

function buildSelect(collection, filter) {
  const params = [collection];
  let sql = "select id, data from documents where collection = $1";
  const equality = {};

  for (const [key, value] of Object.entries(filter || {})) {
    if (key.startsWith("$") || value === null || value === undefined) continue;
    if (typeof value === "object" && !(value instanceof Date)) continue;
    equality[key] = value;
  }

  if (Object.keys(equality).length) {
    params.push(JSON.stringify(equality));
    sql += ` and data @> $${params.length}::jsonb`;
  }

  return { sql, params };
}

function compareForSort(left, right) {
  const a = toComparable(left);
  const b = toComparable(right);
  if (a === b) return 0;
  if (a === undefined || a === null) return 1;
  if (b === undefined || b === null) return -1;
  return a < b ? -1 : 1;
}

function sortRows(rows, spec) {
  const entries = Object.entries(spec || {});
  if (!entries.length) return rows;
  return rows.sort((left, right) => {
    for (const [key, direction] of entries) {
      const result = compareForSort(getPath(left.data, key), getPath(right.data, key));
      if (result !== 0) return direction < 0 ? -result : result;
    }
    return 0;
  });
}

async function findRows(collection, filter, sort, limit) {
  const { sql, params } = buildSelect(collection, filter);
  const result = await pool.query(sql, params);
  let rows = result.rows.filter((row) => matchesFilter(row.data, filter));
  if (sort) rows = sortRows(rows, sort);
  if (limit !== null && limit !== undefined) rows = rows.slice(0, Math.max(0, Number(limit)));
  return rows;
}

async function saveDocument(collection, id, data) {
  await pool.query(
    `insert into documents (collection, id, data, updated_at)
     values ($1, $2, $3::jsonb, now())
     on conflict (collection, id)
     do update set data = excluded.data, updated_at = now()`,
    [collection, id, JSON.stringify(data)],
  );
}

function extractEquality(filter) {
  const out = {};
  for (const [key, value] of Object.entries(filter || {})) {
    if (key.startsWith("$")) continue;
    if (value === null || value === undefined) continue;
    if (typeof value === "object" && !(value instanceof Date)) continue;
    out[key] = value;
  }
  return out;
}

function applyUpdate(data, update) {
  const next = cloneValue(data || {});
  const keys = Object.keys(update || {});
  if (!keys.some((key) => key.startsWith("$"))) {
    Object.assign(next, cloneValue(update || {}));
    return next;
  }

  for (const [operator, operand] of Object.entries(update)) {
    switch (operator) {
      case "$set":
        Object.assign(next, cloneValue(operand || {}));
        break;
      case "$unset":
        for (const key of Object.keys(operand || {})) delete next[key];
        break;
      case "$inc":
        for (const [key, value] of Object.entries(operand || {})) {
          next[key] = Number(next[key] || 0) + Number(value || 0);
        }
        break;
      case "$push":
        for (const [key, value] of Object.entries(operand || {})) {
          if (!Array.isArray(next[key])) next[key] = [];
          next[key].push(...(Array.isArray(value) ? cloneValue(value) : [cloneValue(value)]));
        }
        break;
      case "$addToSet":
        for (const [key, value] of Object.entries(operand || {})) {
          if (!Array.isArray(next[key])) next[key] = [];
          const values = Array.isArray(value) ? value : [value];
          for (const item of values) {
            if (!next[key].some((existing) => deepEqual(existing, item))) next[key].push(cloneValue(item));
          }
        }
        break;
      case "$pull":
        for (const [key, value] of Object.entries(operand || {})) {
          if (!Array.isArray(next[key])) continue;
          next[key] = next[key].filter((item) => !deepEqual(item, value));
        }
        break;
      default:
        break;
    }
  }

  return next;
}

class FindQuery {
  constructor(collection, filter) {
    this.collection = collection;
    this.filter = filter || {};
    this.sortSpec = null;
    this.limitValue = null;
    this.leanValue = false;
  }

  lean() {
    this.leanValue = true;
    return this;
  }

  sort(spec) {
    this.sortSpec = spec;
    return this;
  }

  limit(value) {
    this.limitValue = value;
    return this;
  }

  select() {
    return this;
  }

  async exec() {
    const rows = await findRows(this.collection, this.filter, this.sortSpec, this.limitValue);
    if (this.leanValue) return rows.map((row) => row.data);
    return rows.map((row) => toDocument(this.collection, row.id, row.data));
  }

  then(resolve, reject) {
    return this.exec().then(resolve, reject);
  }

  catch(reject) {
    return this.exec().catch(reject);
  }

  finally(callback) {
    return this.exec().finally(callback);
  }
}

class FindOneQuery {
  constructor(collection, filter) {
    this.collection = collection;
    this.filter = filter || {};
    this.sortSpec = null;
    this.leanValue = false;
  }

  lean() {
    this.leanValue = true;
    return this;
  }

  sort(spec) {
    this.sortSpec = spec;
    return this;
  }

  select() {
    return this;
  }

  async exec() {
    const rows = await findRows(this.collection, this.filter, this.sortSpec, 1);
    if (!rows[0]) return null;
    return this.leanValue ? rows[0].data : toDocument(this.collection, rows[0].id, rows[0].data);
  }

  then(resolve, reject) {
    return this.exec().then(resolve, reject);
  }

  catch(reject) {
    return this.exec().catch(reject);
  }

  finally(callback) {
    return this.exec().finally(callback);
  }
}

class BaseDocument {
  constructor(collection, defaults, data) {
    Object.assign(this, applyDefaults(defaults, data));
    if (!this._id) this._id = crypto.randomUUID();
  }

  async save() {
    if (!this._id) this._id = crypto.randomUUID();
    if (Object.prototype.hasOwnProperty.call(this, "updatedAt")) this.updatedAt = new Date();
    const collection = this.constructor.collectionName;
    await saveDocument(collection, this._id, toPlain(this));
    return this;
  }

  async deleteOne() {
    return deleteDocuments(this.constructor.collectionName, { _id: this._id });
  }

  toObject() {
    return toPlain(this);
  }

  toJSON() {
    return toPlain(this);
  }

  lean() {
    return toPlain(this);
  }
}

function toDocument(collection, id, data) {
  const Model = registry.get(collection) || createModel(collection);
  const document = new Model({ ...data, _id: data._id || id });
  document._id = id;
  return document;
}

async function deleteDocuments(collection, filter) {
  const rows = await findRows(collection, filter, null, null);
  if (!rows.length) return { acknowledged: true, deletedCount: 0 };
  const ids = rows.map((row) => row.id);
  await pool.query("delete from documents where collection = $1 and id = any($2::text[])", [collection, ids]);
  return { acknowledged: true, deletedCount: ids.length };
}

async function updateOne(collection, filter, update, options = {}) {
  const rows = await findRows(collection, filter, null, 1);
  if (rows[0]) {
    const next = applyUpdate(rows[0].data, update);
    await saveDocument(collection, rows[0].id, next);
    return { acknowledged: true, matchedCount: 1, modifiedCount: 1, upsertedCount: 0 };
  }

  if (!options.upsert) {
    return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 0 };
  }

  const Model = registry.get(collection) || createModel(collection);
  const document = new Model(applyUpdate(extractEquality(filter), update));
  await document.save();
  return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 1, upsertedId: document._id };
}

async function findOneAndUpdate(collection, filter, update, options = {}) {
  const rows = await findRows(collection, filter, null, 1);
  if (rows[0]) {
    const previous = rows[0].data;
    const next = applyUpdate(previous, update);
    await saveDocument(collection, rows[0].id, next);
    return toDocument(collection, rows[0].id, options.new === false ? previous : next);
  }

  if (!options.upsert) return null;

  const Model = registry.get(collection) || createModel(collection);
  const document = new Model(applyUpdate(extractEquality(filter), update));
  await document.save();
  return document;
}

async function findOneAndDelete(collection, filter) {
  const rows = await findRows(collection, filter, null, 1);
  if (!rows[0]) return null;
  await pool.query("delete from documents where collection = $1 and id = $2", [collection, rows[0].id]);
  return toDocument(collection, rows[0].id, rows[0].data);
}

function createModel(collection, defaults = {}) {
  if (registry.has(collection)) return registry.get(collection);

  class Model extends BaseDocument {
    constructor(data = {}) {
      super(collection, defaults, data);
    }
  }

  Model.collectionName = collection;
  Model.defaults = defaults;

  Model.findOne = (filter) => new FindOneQuery(collection, filter);
  Model.findById = (id) => new FindOneQuery(collection, { _id: id });
  Model.find = (filter) => new FindQuery(collection, filter);

  Model.create = async (data) => {
    const document = new Model(data);
    await document.save();
    return document;
  };

  Model.insertMany = async (items) => {
    const documents = [];
    for (const item of items || []) {
      const document = new Model(item);
      await document.save();
      documents.push(document);
    }
    return documents;
  };

  Model.updateOne = (filter, update, options) => updateOne(collection, filter, update, options);
  Model.updateMany = async (filter, update, options) => {
    const rows = await findRows(collection, filter, null, null);
    for (const row of rows) await saveDocument(collection, row.id, applyUpdate(row.data, update));
    return { acknowledged: true, matchedCount: rows.length, modifiedCount: rows.length, upsertedCount: 0 };
  };
  Model.deleteOne = (filter) => deleteDocuments(collection, filter);
  Model.deleteMany = (filter) => deleteDocuments(collection, filter);
  Model.findOneAndUpdate = (filter, update, options) => findOneAndUpdate(collection, filter, update, options);
  Model.findOneAndDelete = (filter) => findOneAndDelete(collection, filter);
  Model.countDocuments = async (filter) => (await findRows(collection, filter, null, null)).length;

  registry.set(collection, Model);
  return Model;
}

module.exports = createModel;
