/*
  What kind of picture is inside an MP4 or MOV file? "MP4" is only the box: the
  picture can be H.264, HEVC, AV1… and not every device plays them all.
  Reads only the file's description ("moov"), not the video itself.
*/

const NAMES = { avc1: "H.264", avc3: "H.264", hvc1: "HEVC", hev1: "HEVC", dvh1: "Dolby Vision", dvhe: "Dolby Vision", av01: "AV1", vp09: "VP9", mp4v: "MPEG-4", apcn: "ProRes", apch: "ProRes" };
const MAX_MOOV = 8 * 1024 * 1024;

// `link` must answer Range requests. → "HEVC, hev1.2, 1920×1080", or "" if unknown
const known = new Map();   // asked once per video, however often its row is drawn
export function videoKind(link) {
  if (!known.has(link)) {
    const answer = lookUp(link);
    known.set(link, answer);
    answer.catch(() => known.delete(link));
  }
  return known.get(link);
}
async function lookUp(link) {
  const read = async (start, end) => {
    const res = await fetch(link, { headers: { Range: `bytes=${start}-${end}` } });
    if (res.status !== 206) throw new Error(`Answered ${res.status}`);
    return new DataView(await res.arrayBuffer());
  };
  let at = 0;
  for (let i = 0; i < 40; i++) {
    const head = await read(at, at + 15);
    if (head.byteLength < 16) return "";
    const box = boxAt(head, 0);
    if (box.size < 8) return "";   // 0: runs to the end of the file
    if (box.type === "moov") return box.size > MAX_MOOV ? "" : kindIn(await read(at, at + box.size - 1));
    at += box.size;
  }
  return "";
}

const text = (v, at) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
function boxAt(v, at) {
  const small = v.getUint32(at);
  return small === 1 ? { type: text(v, at + 4), size: Number(v.getBigUint64(at + 8)), head: 16 } : { type: text(v, at + 4), size: small, head: 8 };
}
// The boxes between two places → [{ type, from, to }] (from: after its header)
function boxes(v, from, to) {
  const list = [];
  while (from + 8 <= to) {
    const { type, size, head } = boxAt(v, from);
    if (size < head || from + size > to) break;
    list.push({ type, from: from + head, to: from + size });
    from += size;
  }
  return list;
}

function kindIn(v) {
  const moov = boxes(v, 0, v.byteLength)[0];
  for (const trak of boxes(v, moov.from, moov.to).filter((b) => b.type === "trak")) {
    let box = trak;
    for (const type of ["mdia", "minf", "stbl", "stsd"]) box = box && boxes(v, box.from, box.to).find((b) => b.type === type);
    const entry = box && boxes(v, box.from + 8, box.to)[0];
    if (!entry || !NAMES[entry.type]) continue;   // the sound, or something else
    const size = `${v.getUint16(entry.from + 24)}×${v.getUint16(entry.from + 26)}`;
    const setup = boxes(v, entry.from + 78, entry.to).find((b) => ["avcC", "hvcC", "av1C", "vpcC"].includes(b.type));
    let profile = "";
    if (setup?.type === "avcC") profile = "." + v.getUint8(setup.from + 1);
    if (setup?.type === "hvcC") profile = "." + (v.getUint8(setup.from + 1) & 31);
    return `${NAMES[entry.type]}, ${entry.type}${profile}, ${size}`;
  }
  return "";
}
