// The live site accepts requests up to 4.5 MB. A price list can be larger only because of its pictures
// or a hidden copy of another workbook it links to, which the import never reads.
const LARGE = 3_000_000;
const NOT_NEEDED = /^xl\/(media|externalLinks|embeddings|drawings|printerSettings|charts)\/|^xl\/calcChain\./;

/** The same workbook without those parts. Small files, and anything unexpected, are returned as they are. */
export async function slimExcel(file: File): Promise<Blob> {
  if (file.size < LARGE || !/\.xls[xmb]$/i.test(file.name)) return file;
  const buf = await file.arrayBuffer();
  const v = new DataView(buf);
  // A zip file ends with a list of its parts; keep the wanted ones, still compressed.
  let end = buf.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return file;
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) return file;
  const parts: BlobPart[] = [];
  const list: BlobPart[] = [];
  let size = 0, listSize = 0, kept = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > buf.byteLength || v.getUint32(at, true) !== 0x02014b50) return file;
    const packed = v.getUint32(at + 20, true);
    const nameLen = v.getUint16(at + 28, true);
    const length = 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, at + 46, nameLen));
    if (!NOT_NEEDED.test(name)) {
      const from = v.getUint32(at + 42, true);
      if (packed === 0xffffffff || from === 0xffffffff || v.getUint32(from, true) !== 0x04034b50) return file;
      const head = buf.slice(from, from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true));
      const h = new DataView(head);
      // The sizes may be written after the data; put them in front, as the list has them.
      h.setUint16(6, h.getUint16(6, true) & ~8, true);
      for (const [to, src] of [[14, 16], [18, 20], [22, 24]]) h.setUint32(to, v.getUint32(at + src, true), true);
      const entry = buf.slice(at, at + length);
      const e = new DataView(entry);
      e.setUint16(8, e.getUint16(8, true) & ~8, true);
      e.setUint32(42, size, true);
      parts.push(head, new Uint8Array(buf, from + head.byteLength, packed));
      list.push(entry);
      size += head.byteLength + packed; listSize += length; kept++;
    }
    at += length;
  }
  const tail = new DataView(new ArrayBuffer(22));
  tail.setUint32(0, 0x06054b50, true);
  tail.setUint16(8, kept, true);
  tail.setUint16(10, kept, true);
  tail.setUint32(12, listSize, true);
  tail.setUint32(16, size, true);
  return new Blob([...parts, ...list, tail.buffer]);
}
