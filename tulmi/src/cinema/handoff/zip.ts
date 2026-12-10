/**
 * A ZIP WRITER THAT STREAMS, with no dependency. Everything in an editor's package is already compressed (video, audio, pictures), so
 * nothing is deflated: each entry is STORED, which is also what makes its size and checksum known the moment its bytes are in hand, so
 * its header can be written before the bytes and the file never has to be built in memory. One entry is held at a time.
 *
 * UTF-8 names (general-purpose bit 11), so a Hindi title is a Hindi title in every program that opens it. The date and time of every
 * entry is the one `at` it is given (the DOS clock has no zone and two-second steps), so the same package is the same bytes.
 * No zip64: a package past 65,000 entries or 3.9 GiB is refused in words, rather than written as a file some programs cannot read.
 */
export interface ZipEntry { name: string; bytes: Buffer }

export const MAX_ENTRIES = 65_000;
export const MAX_BYTES = Math.floor(3.9 * 1024 ** 3);

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (IEEE), by table: `zlib.crc32` is not in every Node the engines allow. */
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** MS-DOS time and date, from the UTC clock; the DOS epoch (1980) is the floor. */
export function dosOf(at: Date): { time: number; date: number } {
  const y = Math.min(2107, Math.max(1980, at.getUTCFullYear()));
  return {
    time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1),
    date: ((y - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
  };
}

export class ZipTooBig extends Error {
  constructor(why: string) {
    super(why);
    this.name = "ZipTooBig";
  }
}

const FLAGS = 0x0800;
/** Made by "Unix" (3), version 2.0, so a program that reads permissions finds an ordinary file. */
const MADE_BY = (3 << 8) | 20;
const FILE_MODE = (0o100644 << 16) >>> 0;

export async function* zipStream(entries: AsyncIterable<ZipEntry>, o: { at?: Date } = {}): AsyncGenerator<Buffer> {
  const { time, date } = dosOf(o.at ?? new Date(Date.UTC(1980, 0, 1)));
  const central: Buffer[] = [];
  const seen = new Set<string>();
  let offset = 0;
  let listed = 0;
  for await (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    if (!name.length || name.length > 0xffff) throw new ZipTooBig("A file in the package has no usable name.");
    if (seen.has(e.name)) throw new ZipTooBig("Two files in the package have the same name.");
    seen.add(e.name);
    if (seen.size > MAX_ENTRIES) throw new ZipTooBig("There are too many files for one package.");
    if (offset + e.bytes.length + 30 + name.length + listed + 46 + name.length + 22 > MAX_BYTES) throw new ZipTooBig("The package is too big to hand over in one file.");
    const crc = crc32(e.bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(FLAGS, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(e.bytes.length, 18);
    local.writeUInt32LE(e.bytes.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    const head = Buffer.concat([local, name]);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(MADE_BY, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(FLAGS, 8);
    dir.writeUInt16LE(0, 10);
    dir.writeUInt16LE(time, 12);
    dir.writeUInt16LE(date, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(e.bytes.length, 20);
    dir.writeUInt32LE(e.bytes.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(FILE_MODE, 38);
    dir.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([dir, name]));
    listed += 46 + name.length;
    yield head;
    if (e.bytes.length) yield e.bytes;
    offset += head.length + e.bytes.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  yield cd;
  yield end;
}
