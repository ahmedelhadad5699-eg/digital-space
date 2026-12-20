// records.js — the one small module that owns where building records come from.
// Today it reads records.json. To move to a real database later, replace the
// bodies of initRecords() and getRecordById() with calls to your API
// (e.g. fetch('/api/records/' + id)) and keep the same two functions.
// world.js never touches this file: it only stores numeric record ids.

const SOURCE = './records.json';

let byId = new Map();
let loaded = false;

export async function initRecords() {
  if (loaded) return byId.size;
  const res = await fetch(SOURCE, { cache: 'no-cache' });
  if (!res.ok) throw new Error('records source failed: ' + res.status);
  const data = await res.json();
  const list = Array.isArray(data) ? data : data.records || [];
  byId = new Map();
  for (const r of list) byId.set(Number(r.id), r);
  loaded = true;
  return byId.size;
}

export function recordCount() {
  return byId.size;
}

export async function getRecordById(id) {
  return byId.get(Number(id)) || null;
}
