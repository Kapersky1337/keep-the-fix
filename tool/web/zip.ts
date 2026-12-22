/** A zip file without compression, so the page needs no library. */
const TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (data: Uint8Array): number => {
  let c = 0xffffffff;
  for (const b of data) c = TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

export function zip(files: readonly { readonly name: string; readonly text: string }[], when: Date): Blob {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const day = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const parts: BlobPart[] = [];
  const index: BlobPart[] = [];
  let at = 0;
  let size = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const data = new TextEncoder().encode(f.text);
    const sum = crc(data);
    const head = (signature: number, extra: number): DataView => {
      const v = new DataView(new ArrayBuffer(30 + extra));
      const o = extra ? 2 : 0;
      v.setUint32(0, signature, true);
      if (extra) v.setUint16(4, 20, true);
      v.setUint16(4 + o, 20, true);
      v.setUint16(6 + o, 0x0800, true); // names are UTF-8
      v.setUint16(10 + o, time, true);
      v.setUint16(12 + o, day, true);
      v.setUint32(14 + o, sum, true);
      v.setUint32(18 + o, data.length, true);
      v.setUint32(22 + o, data.length, true);
      v.setUint16(26 + o, name.length, true);
      return v;
    };
    parts.push(head(0x04034b50, 0).buffer as ArrayBuffer, name, data);
    const entry = head(0x02014b50, 16);
    entry.setUint32(42, at, true);
    index.push(entry.buffer as ArrayBuffer, name);
    at += 30 + name.length + data.length;
    size += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...index, end.buffer as ArrayBuffer], { type: 'application/zip' });
}
