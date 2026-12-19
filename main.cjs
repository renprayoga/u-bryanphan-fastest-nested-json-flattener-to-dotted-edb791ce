const { readFileSync, writeFileSync, readdirSync } = require("node:fs");

// Trie-interned dotted-column flattener, loaded through a one-line main.ts
// (a CommonJS body starts faster than a type-stripped module of this size).
// Each distinct path is interned once as a node; a node created through a
// dotted key ("a.b") is the same node a nested path (a -> b) reaches, so
// both spellings share one column. Rows are stored as sparse
// (provisionalColumnId, formattedCell) pairs in two flat arrays; column
// names are sorted once (default UTF-16 order) and ids remapped for emit.

function quoteField(s) {
  // Four native indexOf scans beat a regex test on mostly-short fields.
  if (s.indexOf(",") < 0 && s.indexOf('"') < 0 &&
      s.indexOf("\n") < 0 && s.indexOf("\r") < 0) return s;
  return '"' + (s.indexOf('"') < 0 ? s : s.replaceAll('"', '""')) + '"';
}

let inputName = null;
try {
  const names = readdirSync("/input");
  for (let i = 0; i < names.length; i++) {
    if (names[i].endsWith(".in")) { inputName = names[i]; break; }
  }
} catch {}
const text = inputName
  ? readFileSync("/input/" + inputName, "utf8")
  : readFileSync(0, "utf8");
const rows = JSON.parse(text);

// Node: { name, id (provisional column id, -1 until a leaf names it), kids }
const byName = Object.create(null);
const root = { name: "", id: -1, kids: Object.create(null) };
const colNames = [];
const pairCol = [];
const pairVal = [];
const rowStart = new Array(rows.length + 1);

function walk(obj, node) {
  const kids = node.kids;
  for (const key in obj) {
    let child = kids[key];
    if (child === undefined) {
      const name = node === root ? key : node.name + "." + key;
      child = byName[name];
      if (child === undefined) {
        child = { name, id: -1, kids: Object.create(null) };
        byName[name] = child;
      }
      kids[key] = child;
    }
    const v = obj[key];
    const t = typeof v;
    if (t === "object" && v !== null && !Array.isArray(v)) {
      walk(v, child);
    } else {
      let id = child.id;
      if (id < 0) {
        id = colNames.length;
        child.id = id;
        colNames.push(child.name);
      }
      pairCol.push(id);
      // Strings first: they are the common leaf in most of the test shapes.
      if (t === "string") pairVal.push(quoteField(v));
      else if (v === null) pairVal.push("");
      else if (t === "object") pairVal.push(quoteField(JSON.stringify(v)));
      else pairVal.push(String(v));
    }
  }
}

for (let r = 0; r < rows.length; r++) {
  rowStart[r] = pairCol.length;
  walk(rows[r], root);
}
rowStart[rows.length] = pairCol.length;

const nCols = colNames.length;
const sorted = colNames.slice().sort();
const remap = new Int32Array(nCols);
for (let i = 0; i < nCols; i++) remap[byName[sorted[i]].id] = i;

const parts = new Array(rows.length + 1);
let header = "";
for (let i = 0; i < nCols; i++) {
  if (i) header += ",";
  header += quoteField(sorted[i]);
}
parts[0] = header;

const avgCells = rows.length ? pairCol.length / rows.length : 0;
if (nCols <= 72 || avgCells * 3 >= nCols) {
  // Dense emit: one reused cell array, join, then clear only touched slots.
  const cells = new Array(nCols).fill("");
  for (let r = 0; r < rows.length; r++) {
    const start = rowStart[r], end = rowStart[r + 1];
    for (let i = start; i < end; i++) cells[remap[pairCol[i]]] = pairVal[i];
    parts[r + 1] = cells.join(",");
    for (let i = start; i < end; i++) cells[remap[pairCol[i]]] = "";
  }
} else {
  // Sparse emit: insertion-sort the row's few pairs by final position and
  // write comma runs for the empty gaps instead of joining mostly blanks.
  const commas = new Array(nCols + 1);
  commas[0] = "";
  for (let i = 1; i <= nCols; i++) commas[i] = commas[i - 1] + ",";
  for (let r = 0; r < rows.length; r++) {
    const start = rowStart[r], end = rowStart[r + 1];
    for (let i = start + 1; i < end; i++) {
      const c = pairCol[i], v = pairVal[i], p = remap[c];
      let j = i - 1;
      while (j >= start && remap[pairCol[j]] > p) {
        pairCol[j + 1] = pairCol[j];
        pairVal[j + 1] = pairVal[j];
        j--;
      }
      pairCol[j + 1] = c;
      pairVal[j + 1] = v;
    }
    if (start === end) { parts[r + 1] = commas[nCols - 1]; continue; }
    let s = "";
    let prev = -1;
    for (let i = start; i < end; i++) {
      const p = remap[pairCol[i]];
      // Leading run is p commas; a later run is p-prev (separator + gaps).
      s += commas[prev < 0 ? p : p - prev] + pairVal[i];
      prev = p;
    }
    s += commas[nCols - 1 - prev];
    parts[r + 1] = s;
  }
}

const out = parts.join("\n") + "\n";
if (inputName) {
  writeFileSync("/output/" + inputName.slice(0, -3) + ".out", out);
} else {
  process.stdout.write(out);
}
