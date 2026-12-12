// 测试共用：手写 ZIP 结构，生成正常与恶意的安装来源夹具（registry-foundation D5）。
// 不用解压库生成，是为了能写出库不会产生的条目：路径穿越、符号链接、条目头声明大小与实际不符等。
import { deflateRawSync } from 'node:zlib';

export interface ZipEntry {
  name: string;
  data?: Buffer | string;
  dir?: boolean;
  symlinkTarget?: string; // 写成 unix 符号链接条目（外部属性 S_IFLNK），内容为目标路径
  declaredSize?: number; // 条目头里声明的解压后大小；缺省为实际大小
  method?: 'store' | 'deflate';
  nameBytes?: Buffer; // 文件名的原始字节（缺省为 name 的 UTF-8）
  efs?: boolean; // 是否设置通用标志位 11（文件名为 UTF-8）；缺省 true
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZip(entries: ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = e.nameBytes ?? Buffer.from(e.dir && !e.name.endsWith('/') ? `${e.name}/` : e.name, 'utf8');
    const flags = e.efs === false ? 0 : 0x0800;
    const raw = e.symlinkTarget !== undefined ? Buffer.from(e.symlinkTarget, 'utf8') : Buffer.from(e.data ?? '');
    const method = e.dir ? 0 : (e.method ?? 'deflate') === 'deflate' ? 8 : 0;
    const body = method === 8 ? deflateRawSync(raw) : raw;
    const crc = crc32(raw);
    const usize = e.declaredSize ?? raw.length;
    const mode = e.symlinkTarget !== undefined ? 0o120777 : e.dir ? 0o040755 : 0o100644;
    const external = ((mode << 16) | (e.dir ? 0x10 : 0)) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6); // 0x0800：UTF-8 文件名
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x5b21, 12); // 2025-09-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(usize, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // 由 unix 生成，外部属性高 16 位是文件模式
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x5b21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(usize, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(external, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

export function skillMd(name: string, version = '1.0.0'): string {
  return `---\nname: ${name}\nversion: ${version}\ndescription: fixture ${name}\n---\n\n# ${name}\n`;
}

const skill = (dir: string, name: string, version = '1.0.0'): ZipEntry[] => [
  { name: `${dir}/SKILL.md`, data: skillMd(name, version) },
  { name: `${dir}/notes.md`, data: `notes for ${name}\n` },
];

// ---- 正常夹具 ----

export const goodZips = {
  single: () => buildZip(skill('demo', 'demo')),
  multi: () => buildZip([...skill('skills/alpha', 'alpha'), ...skill('skills/beta', 'beta')]),
  // 技能目录下还有一个含 SKILL.md 的子目录：只算外层一个技能
  nested: () => buildZip([...skill('outer', 'outer'), { name: 'outer/inner/SKILL.md', data: skillMd('inner') }]),
  withGit: () => buildZip([...skill('demo', 'demo'), { name: 'demo/.git/config', data: '[core]\n' }]),
  withScript: () => buildZip([...skill('demo', 'demo'), { name: 'demo/scripts/run.sh', data: '#!/bin/sh\necho hi\n' }]),
  // codeload 的仓库包：顶层目录 <repo>-<ref>/
  github: (repo: string, ref: string, sub = 'skills/demo', name = 'demo', version = '1.0.0') =>
    buildZip([{ name: `${repo}-${ref}/README.md`, data: '# repo\n' }, ...skill(`${repo}-${ref}/${sub}`, name, version)]),
};

// ---- 恶意夹具：每个都应被拒绝 ----

export const badZips: Record<string, () => Buffer> = {
  absolutePosix: () => buildZip([...skill('demo', 'demo'), { name: '/tmp/evil.txt', data: 'x' }]),
  absoluteWindows: () => buildZip([...skill('demo', 'demo'), { name: 'C:/evil.txt', data: 'x' }]),
  driveRelative: () => buildZip([...skill('demo', 'demo'), { name: 'C:evil.txt', data: 'x' }]),
  dotdotSlash: () => buildZip([...skill('demo', 'demo'), { name: 'demo/../../outside.txt', data: 'x' }]),
  dotdotBackslash: () => buildZip([...skill('demo', 'demo'), { name: 'demo\\..\\..\\outside.txt', data: 'x' }]),
  symlinkEntry: () => buildZip([...skill('demo', 'demo'), { name: 'demo/link', symlinkTarget: '../../outside' }]),
  colon: () => buildZip([...skill('demo', 'demo'), { name: 'demo/a:b.txt', data: 'x' }]),
  reservedName: () => buildZip([...skill('demo', 'demo'), { name: 'demo/CON', data: 'x' }]),
  reservedWithExt: () => buildZip([...skill('demo', 'demo'), { name: 'demo/nul.txt', data: 'x' }]),
  reservedComPort: () => buildZip([...skill('demo', 'demo'), { name: 'demo/com1.md', data: 'x' }]),
  trailingDot: () => buildZip([...skill('demo', 'demo'), { name: 'demo/file.', data: 'x' }]),
  trailingSpace: () => buildZip([...skill('demo', 'demo'), { name: 'demo/file ', data: 'x' }]),
  caseDuplicate: () => buildZip([...skill('demo', 'demo'), { name: 'demo/Readme.md', data: 'a' }, { name: 'demo/README.md', data: 'b' }]),
};

// 条目数超限：count 个小文件。
export function tooManyEntries(count = 5001): Buffer {
  const entries: ZipEntry[] = [{ name: 'demo/SKILL.md', data: skillMd('demo') }];
  for (let i = 1; i < count; i++) entries.push({ name: `demo/f${i}.txt`, data: 'x', method: 'store' });
  return buildZip(entries);
}

// 压缩炸弹：条目头声明 declared 字节，实际解出 actual 字节（全为 0，压缩后很小）。
export function lyingBomb(actual: number, declared = 1024): Buffer {
  return buildZip([...skill('demo', 'demo'), { name: 'demo/blob.bin', data: Buffer.alloc(actual), declaredSize: declared }]);
}

// 解压总量超限：count 个各 size 字节的文件（每个都不超过单文件上限）。
export function totalOver(count: number, size: number): Buffer {
  const entries: ZipEntry[] = [...skill('demo', 'demo')];
  for (let i = 0; i < count; i++) entries.push({ name: `demo/part${i}.bin`, data: Buffer.alloc(size) });
  return buildZip(entries);
}
