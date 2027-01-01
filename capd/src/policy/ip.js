function ipv4ToInt(s) {
  let int = 0;
  let part = 0;
  let digits = 0;
  let dots = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 46) {
      if (!digits || ++dots > 3) return null;
      int = int * 256 + part;
      part = 0;
      digits = 0;
      continue;
    }
    if (c < 48 || c > 57 || ++digits > 3) return null;
    part = part * 10 + c - 48;
    if (part > 255) return null;
  }
  return dots === 3 && digits ? int * 256 + part : null;
}

const GROUP = /^[0-9a-f]{1,4}$/i;

export function ipv6ToBytes(addr) {
  let a = String(addr ?? "");
  const dotted = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  if (dotted) {
    const [b0, b1, b2, b3] = dotted.slice(2).map(Number);
    if (b0 > 255 || b1 > 255 || b2 > 255 || b3 > 255) return null;
    a = `${dotted[1]}${((b0 << 8) | b1).toString(16)}:${((b2 << 8) | b3).toString(16)}`;
  }
  const [left, right, extra] = a.split("::");
  if (extra !== undefined) return null;
  const l = left ? left.split(":") : [];
  const r = right ? right.split(":") : [];
  if (right !== undefined && l.length + r.length > 7) return null;
  const groups =
    right === undefined
      ? l
      : [...l, ...Array(8 - l.length - r.length).fill("0"), ...r];
  if (groups.length !== 8 || !groups.every((g) => GROUP.test(g))) return null;
  const bytes = new Uint8Array(16);
  groups.forEach((g, i) => {
    const n = Number.parseInt(g, 16);
    bytes[i * 2] = n >> 8;
    bytes[i * 2 + 1] = n & 0xff;
  });
  return bytes;
}

const isV4 = (s) => s.includes(".") && !s.includes(":");

export function parseIp(ip) {
  const s = String(ip ?? "");
  if (isV4(s)) {
    const int = ipv4ToInt(s);
    return int === null ? null : { v4: true, int };
  }
  const bytes = ipv6ToBytes(s);
  return bytes ? { v4: false, bytes } : null;
}

export function canonicalIp(ip) {
  const s = String(ip ?? "").trim();
  const parsed = /^[0-9a-f:.]+$/i.test(s) ? parseIp(s) : null;
  if (parsed?.v4) return /(^|\.)0\d/.test(s) ? null : s;
  const bytes = parsed?.bytes;
  if (!bytes) return null;
  const groups = Array.from({ length: 8 }, (_, i) =>
    ((bytes[i * 2] << 8) | bytes[i * 2 + 1]).toString(16),
  );
  let start = -1;
  let length = 0;
  for (let i = 0; i < 8; i++) {
    let j = i;
    while (j < 8 && groups[j] === "0") j++;
    if (j - i > length) {
      start = i;
      length = j - i;
    }
    if (j > i) i = j;
  }
  if (length < 2) return groups.join(":");
  return `${groups.slice(0, start).join(":")}::${groups.slice(start + length).join(":")}`;
}

export function canonicalCidr(cidr) {
  if (!parseCidr(cidr)) return null;
  const [range, prefix] = String(cidr).trim().split("/");
  const ip = canonicalIp(range);
  return ip ? `${ip}/${Number(prefix)}` : null;
}

export function narrowRange(line) {
  const [ip, bits] = line.split("/");
  if (bits === undefined) return !!parseIp(ip);
  return Number(bits) >= (ip.includes(":") ? 19 : 8) && !!parseCidr(line);
}

export function parseCidr(cidr) {
  const [range, prefix, extra] = String(cidr).trim().split("/");
  if (!range || extra !== undefined || !/^\d{1,3}$/.test(prefix ?? ""))
    return null;
  const bits = Number(prefix);
  const parsed = parseIp(range);
  if (!parsed) return null;
  if (parsed.v4) {
    if (bits > 32) return null;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return { v4: true, mask, base: (parsed.int & mask) >>> 0 };
  }
  if (bits > 128) return null;
  return { v4: false, bits, base: parsed.bytes };
}

export function ipInCidr(ip, parsed) {
  if (!ip || !parsed) return false;
  const addr = typeof ip === "string" ? parseIp(ip) : ip;
  if (!addr || addr.v4 !== parsed.v4) return false;
  if (parsed.v4) return (addr.int & parsed.mask) >>> 0 === parsed.base;
  const full = Math.floor(parsed.bits / 8);
  for (let i = 0; i < full; i++)
    if (addr.bytes[i] !== parsed.base[i]) return false;
  if (parsed.bits % 8 === 0) return true;
  const mask = 0xff << (8 - (parsed.bits % 8));
  return (addr.bytes[full] & mask) === (parsed.base[full] & mask);
}

const maskedKey = (bytes, bits) => {
  let key = "";
  for (let i = 0; i < 16; i += 2) {
    const left = bits - i * 8;
    if (left <= 0) break;
    const group = (bytes[i] << 8) | bytes[i + 1];
    key += String.fromCharCode(
      left >= 16 ? group : group & (0xffff << (16 - left)),
    );
  }
  return key;
};

export function ipv4Index() {
  let forever = [];
  let sorted = new Uint32Array(0);
  const rest = new Map();
  const has = (int) => {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (sorted[middle] < int) low = middle + 1;
      else high = middle;
    }
    return sorted[low] === int;
  };
  return {
    load(int, expires) {
      if (expires) rest.set(int, expires);
      else forever.push(int);
    },
    seal() {
      sorted = Uint32Array.from(forever).sort();
      forever = [];
    },
    set: (int, expires) => rest.set(int, expires),
    delete: (int) => (has(int) ? rest.set(int, null) : rest.delete(int)),
    get: (int) => (rest.has(int) ? rest.get(int) : has(int) ? 0 : null),
  };
}

export function cidrIndex() {
  const v4 = new Map();
  const v6 = new Map();
  return {
    size: 0,
    add(parsed, value) {
      const size = parsed.v4 ? parsed.mask : parsed.bits;
      const sizes = parsed.v4 ? v4 : v6;
      if (!sizes.has(size)) sizes.set(size, new Map());
      const nets = sizes.get(size);
      const key = parsed.v4 ? parsed.base : maskedKey(parsed.base, size);
      const values = nets.get(key);
      if (values) values.push(value);
      else nets.set(key, [value]);
      this.size++;
    },
    remove(parsed, matches) {
      const size = parsed.v4 ? parsed.mask : parsed.bits;
      const nets = (parsed.v4 ? v4 : v6).get(size);
      const key = parsed.v4 ? parsed.base : maskedKey(parsed.base, size);
      const values = nets?.get(key) ?? [];
      const kept = values.filter((value) => !matches(value));
      if (kept.length === values.length) return;
      this.size -= values.length - kept.length;
      if (kept.length) nets.set(key, kept);
      else nets.delete(key);
    },
    find(addr) {
      const found = [];
      if (!addr) return found;
      for (const [size, nets] of addr.v4 ? v4 : v6) {
        const hit = nets.get(
          addr.v4 ? (addr.int & size) >>> 0 : maskedKey(addr.bytes, size),
        );
        if (hit) found.push(...hit);
      }
      return found;
    },
  };
}

export const isIp = (s) => canonicalIp(s) !== null;
