import { inflateRawSync } from "node:zlib";

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const DEFLATED = 8;

export class ZipTooLargeError extends Error {}

/**
 * Unpacks every entry of a zip file, one at a time, and throws once a limit is passed. The sizes
 * written in the file are not trusted: a crafted archive can claim to be small.
 */
export function assertUnpackedSize(bytes: Uint8Array, limits: { total: number; xml: number }): void {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end === -1 || zip.readUInt32LE(end) !== END_OF_DIRECTORY) throw new Error("The file is not a complete zip archive.");
  const entries = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  let total = 0;
  let xml = 0;
  for (let i = 0; i < entries; i++) {
    if (zip.readUInt32LE(at) !== DIRECTORY_ENTRY) throw new Error("The zip directory is damaged.");
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    const local = zip.readUInt32LE(at + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + packed);

    const isXml = /\.(xml|rels)$/i.test(name);
    const room = Math.min(limits.total - total, isXml ? limits.xml - xml : Number.POSITIVE_INFINITY);
    const size = method === DEFLATED ? inflatedSize(data, room) : packed;
    if (size > room) throw new ZipTooLargeError(`${name} is too large when unpacked.`);
    total += size;
    if (isXml) xml += size;
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
}

function inflatedSize(data: Buffer, room: number): number {
  try {
    return inflateRawSync(data, { maxOutputLength: Math.max(1, room) }).length;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") return Number.POSITIVE_INFINITY;
    throw error;
  }
}
