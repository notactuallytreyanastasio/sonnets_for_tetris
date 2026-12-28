import { deflateRawSync } from "node:zlib";
export interface ArchiveFile { readonly path: string; readonly bytes: Buffer; readonly executable?: boolean; }
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) === 0 ? 0 : 0xedb88320); }
  return (crc ^ 0xffffffff) >>> 0;
}
/** Standard UTF-8 DEFLATE ZIP, fixed timestamps; no platform tools or ZIP64 needed. */
export function zipFiles(files: readonly ArchiveFile[]): Buffer {
  if (files.length > 65535) throw new Error("Too many ZIP entries");
  const names = new Set<string>(); const local: Buffer[] = []; const central: Buffer[] = []; let offset = 0;
  for (const file of files) {
    if (!file.path.split("/").every(part => part !== "." && part !== ".." && /^[A-Za-z0-9._-]+$/.test(part)) || names.has(file.path)) throw new Error("Invalid or duplicate ZIP path");
    names.add(file.path);
    const name = Buffer.from(file.path, "utf8"); const packed = deflateRawSync(file.bytes); const crc = crc32(file.bytes);
    if (name.length > 65535 || file.bytes.length > 0xffffffff || packed.length > 0xffffffff || offset > 0xffffffff) throw new Error("ZIP64 required");
    const header = Buffer.alloc(30); header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6); header.writeUInt16LE(8, 8); header.writeUInt16LE(0x21, 12);
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(packed.length, 18); header.writeUInt32LE(file.bytes.length, 22); header.writeUInt16LE(name.length, 26);
    local.push(header, name, packed);
    const directory = Buffer.alloc(46); directory.writeUInt32LE(0x02014b50, 0); directory.writeUInt16LE(0x314, 4); directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0x800, 8); directory.writeUInt16LE(8, 10); directory.writeUInt16LE(0x21, 14);
    directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(packed.length, 20); directory.writeUInt32LE(file.bytes.length, 24); directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(((file.executable === true ? 0o100755 : 0o100644) << 16) >>> 0, 38); directory.writeUInt32LE(offset, 42);
    central.push(directory, name); offset += header.length + name.length + packed.length;
  }
  const directory = Buffer.concat(central);
  if (offset + directory.length > 0xffffffff) throw new Error("ZIP64 required");
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
