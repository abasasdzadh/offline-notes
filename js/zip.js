/* zip.js — ساخت و خواندن ZIP به‌صورت خالص (بدون هیچ کتابخانه)؛ برای پشتیبان کامل */
'use strict';
const MiniZip = (() => {
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  const u16 = v => new Uint8Array([v & 255, (v >>> 8) & 255]);
  const u32 = v => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]);
  const cat = arrs => {
    const len = arrs.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(len);
    let o = 0;
    for (const a of arrs) { out.set(a, o); o += a.length; }
    return out;
  };
  const utf8 = s => new TextEncoder().encode(s);

  async function deflateRaw(data) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const cs = new CompressionStream('deflate-raw');
      const w = cs.writable.getWriter();
      w.write(data); w.close();
      const ab = await new Response(cs.readable).arrayBuffer();
      return new Uint8Array(ab);
    } catch (_) { return null; }
  }

  async function inflateRaw(data) {
    const ds = new DecompressionStream('deflate-raw');
    const w = ds.writable.getWriter();
    w.write(data); w.close();
    const ab = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(ab);
  }

  /* entries: [{name, data:string|Uint8Array|ArrayBuffer}] → Blob(zip) */
  async function build(entries) {
    const chunks = [], central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = u16((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1));
    const dosDate = u16(((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate());

    for (const ent of entries) {
      const nameB = utf8(ent.name);
      let data = (typeof ent.data === 'string') ? utf8(ent.data) : ent.data;
      if (!(data instanceof Uint8Array)) data = new Uint8Array(data);
      const crc = crc32(data);
      const comp = await deflateRaw(data);
      const method = (comp && comp.length < data.length) ? 8 : 0;
      const payload = (method === 8) ? comp : data;
      const local = cat([
        u32(0x04034b50), u16(20), u16(method), u16(0x0800),
        dosTime, dosDate, u32(crc), u32(payload.length), u32(data.length),
        u16(nameB.length), u16(0),
        nameB, payload
      ]);
      chunks.push(local);
      central.push({ nameB, crc, csize: payload.length, usize: data.length, method, offset });
      offset += local.length;
    }

    const cdStart = offset;
    for (const c of central) {
      const cd = cat([
        u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(c.method),
        dosTime, dosDate, u32(c.crc), u32(c.csize), u32(c.usize),
        u16(c.nameB.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.offset),
        c.nameB
      ]);
      chunks.push(cd);
      offset += cd.length;
    }
    const cdSize = offset - cdStart;
    chunks.push(cat([
      u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length),
      u32(cdSize), u32(cdStart), u16(0)
    ]));
    return new Blob(chunks, { type: 'application/zip' });
  }

  /* blob → [{name, data:Uint8Array}] (پشتیبانی از روش Store و Deflate) */
  async function read(blob) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const dv = i => buf[i] | (buf[i + 1] << 8);
    const quad = i => buf[i] | (buf[i + 1] << 8) | (buf[i + 2] << 16) | (buf[i + 3] << 24);
    let e = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65536); i--) {
      if (quad(i) === 0x06054b50) { e = i; break; }
    }
    if (e < 0) throw new Error('ساختار ZIP معتبر نیست (EOCD یافت نشد)');
    const count = dv(e + 10);
    let p = quad(e + 16);
    const out = [];
    const td = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (p + 46 > buf.length || quad(p) !== 0x02014b50) throw new Error('ساختار ZIP مخدوش است');
      const method = dv(p + 10);
      const csize = quad(p + 20);
      const nameLen = dv(p + 28), extraLen = dv(p + 30), cmtLen = dv(p + 32);
      const lho = quad(p + 42);
      const name = td.decode(buf.slice(p + 46, p + 46 + nameLen));
      const lhName = dv(lho + 26), lhExtra = dv(lho + 28);
      const dataStart = lho + 30 + lhName + lhExtra;
      const data = buf.slice(dataStart, dataStart + csize);
      let raw;
      if (method === 0) raw = data;
      else if (method === 8) raw = await inflateRaw(data);
      else throw new Error('روش فشرده‌سازی پشتیبانی نمی‌شود: ' + method);
      out.push({ name, data: raw });
      p += 46 + nameLen + extraLen + cmtLen;
    }
    return out;
  }

  return { build, read };
})();
window.MiniZip = MiniZip;
