/* Organization Details — minimal .xlsx reader that runs entirely in the owner's browser.
   The workbook is parsed locally; only the cleaned rows are sent (to the verified, owner-only API). No third-party code. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.OrgXlsx = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  async function inflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /** Reads a ZIP into a Map(name -> () => Promise<Uint8Array>) using the central directory. */
  function readZip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('This does not look like an .xlsx file');
    const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
    const files = new Map(), dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Corrupt workbook');
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      files.set(name, async () => {
        const lnlen = dv.getUint16(off + 26, true), lxlen = dv.getUint16(off + 28, true), start = off + 30 + lnlen + lxlen;
        const data = u8.subarray(start, start + csize);
        return method === 0 ? data : inflateRaw(data);
      });
      p += 46 + nlen + xlen + clen;
    }
    return files;
  }

  const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&amp;/g, '&');
  const text = async (files, name) => { const f = files.get(name); return f ? new TextDecoder().decode(await f()) : ''; };
  const colIndex = ref => { const m = /^([A-Z]+)/.exec(ref); let n = 0; for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

  function parseShared(xml) {
    const out = []; const re = /<si\b[^>]*>([\s\S]*?)<\/si>/g; let m;
    while ((m = re.exec(xml))) { let s = ''; const tr = /<t\b[^>]*>([\s\S]*?)<\/t>/g; let t; while ((t = tr.exec(m[1]))) s += t[1]; out.push(ent(s)); }
    return out;
  }

  function parseSheet(xml, shared) {
    const rows = []; const rr = /<row\b[^>]*?\br="(\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g; let r;
    while ((r = rr.exec(xml))) {
      const cells = []; const cr = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let c;
      while ((c = cr.exec(r[2] || ''))) {
        const attrs = c[1], body = c[2] || '';
        const ref = /\br="([A-Z]+\d+)"/.exec(attrs); if (!ref) continue;
        const t = (/\bt="(\w+)"/.exec(attrs) || [])[1];
        let v = null; const vm = /<v>([\s\S]*?)<\/v>/.exec(body);
        if (t === 's' && vm) v = shared[+vm[1]];
        else if (t === 'inlineStr') { const im = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body); v = im ? ent(im[1]) : null; }
        else if (t === 'str' && vm) v = ent(vm[1]);
        else if (t === 'b' && vm) v = vm[1] === '1';
        else if (t === 'e') v = null;
        else if (vm) v = Number(vm[1]);
        cells[colIndex(ref[1])] = v;
      }
      rows[+r[1] - 1] = cells;
    }
    return rows;
  }

  const serialToISO = n => new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);

  /** Resource Register → array of records in the module's own field names. */
  const HEADER_MAP = {
    'full name': 'name', 'employee id': 'empId', 'email id': 'email', 'role': 'roleOriginal', 'customer': 'customer', 'project': 'project',
    'pod': 'pod', 'pod type': 'podType', 'reporting manager': 'reportingManager', 'otc manager': 'otcManager', 'location': 'location',
    'skillset': 'skillset', 'actual doj': 'doj', 'total experience (years)': 'totalExp', 'seniority (sr / jr)': 'seniority',
    'effective lwd': 'effectiveLwd', 'exit type': 'exitType', 'exit reason': 'exitReason', 'actual left date': 'exitDate', 'comments': 'comments', 'status': '_status'
  };
  const DATE_FIELDS = new Set(['doj', 'effectiveLwd', 'exitDate']);

  async function readResourceRegister(arrayBuffer) {
    const files = readZip(arrayBuffer);
    const wb = await text(files, 'xl/workbook.xml'), rels = await text(files, 'xl/_rels/workbook.xml.rels');
    const sh = [...wb.matchAll(/<sheet\b[^>]*?\bname="([^"]+)"[^>]*?\br:id="([^"]+)"/g)].map(m => ({ name: ent(m[1]), rid: m[2] }));
    const target = rid => { const m = new RegExp('<Relationship\\b[^>]*?\\bId="' + rid + '"[^>]*?\\bTarget="([^"]+)"').exec(rels) || new RegExp('<Relationship\\b[^>]*?\\bTarget="([^"]+)"[^>]*?\\bId="' + rid + '"').exec(rels); return m && m[1]; };
    const sheet = sh.find(s => /^resource register$/i.test(s.name)) || null;
    if (!sheet) throw new Error('Could not find a “Resource Register” sheet in this workbook. Sheets found: ' + sh.map(s => s.name).join(', '));
    let path = target(sheet.rid); path = path.startsWith('/') ? path.slice(1) : 'xl/' + path.replace(/^\.?\//, '');
    const shared = parseShared(await text(files, 'xl/sharedStrings.xml'));
    const rows = parseSheet(await text(files, path), shared);
    const hi = rows.findIndex(r => r && r.some(v => String(v).toLowerCase() === 'full name') && r.some(v => String(v).toLowerCase() === 'email id'));
    if (hi < 0) throw new Error('Could not find the header row (Full Name / Email ID) in the Resource Register');
    const cols = []; rows[hi].forEach((h, i) => { const f = HEADER_MAP[String(h || '').trim().toLowerCase()]; if (f) cols.push([i, f]); });
    const out = [];
    for (let i = hi + 1; i < rows.length; i++) {
      const r = rows[i]; if (!r) continue;
      const rec = {};
      for (const [ci, f] of cols) {
        let v = r[ci]; if (v === undefined || v === null || v === '') continue;
        if (DATE_FIELDS.has(f)) v = typeof v === 'number' ? serialToISO(v) : String(v).slice(0, 10);
        else if (f === 'empId') v = typeof v === 'number' ? String(Math.round(v)) : String(v).trim();
        else if (f === 'totalExp') v = Number(v);
        else v = typeof v === 'string' ? v.trim() : v;
        rec[f] = v;
      }
      if (!rec.name) continue;
      if (rec._status === 'Not Joined') rec.notJoined = true;
      delete rec._status;
      if (rec.exitDate && !rec.exitType) rec.exitType = 'Resignation';
      out.push(rec);
    }
    return out;
  }

  return { readResourceRegister, serialToISO };
});
