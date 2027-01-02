/*
  A video that can be read while it's still downloading.
  It comes in one long request (few requests, no waiting between pieces). Asking
  for a part far ahead moves the download there; the gaps are filled afterwards.
  If the connection drops or hangs, it carries on from where it was.
*/
const NEAR = 512 * 1024;       // this close ahead, waiting beats a new request
const HANGS_AFTER = 8000;      // ms without any data
const TRIES = 6;               // in a row, without getting anything

export class VideoFile {
  // links: the same video, best one first
  constructor(links) {
    this.links = links.filter(Boolean);
    this.parts = [];           // what has arrived: [from, to], in order
    this.waiting = [];         // reads that need more: { start, end, done, fail }
    this.at = 0;               // where the download is
    this.readAt = 0;           // where the player last read
    this.failed = 0;
  }

  // → the size in bytes. The download goes on unless it's bigger than `limit`.
  async open(limit = Infinity) {
    if (this.size) { if (!this.running && !this.complete) this.load(); return this.size; }
    let reply, status = 0;
    while (!reply && this.links.length) {
      this.stop = new AbortController();
      reply = await fetch(this.links[0], { signal: this.stop.signal }).catch(() => null);
      if (this.closed) throw new Error("Closed");
      const size = Number(reply?.headers.get("content-length"));
      if (reply?.status === 200 && size) this.size = size;
      else { status = reply?.status || status; this.stop.abort(); reply = null; this.links.shift(); }
    }
    if (!reply) throw new Error(status === 403 ? "This video's link has expired. Reload the page to watch it." : `The video can't load right now${status ? ` (error ${status})` : ""}. Reload the page to try again.`);
    if (this.size > limit) this.stop.abort();
    else { this.bytes = new Uint8Array(this.size); this.load(reply); }
    return this.size;
  }

  get complete() { return this.parts.length === 1 && this.parts[0][0] === 0 && this.parts[0][1] === this.size; }
  partAt(byte) { return this.parts.find(([from, to]) => from <= byte && byte < to); }
  // How much has arrived after the place the player is reading
  get ahead() { const part = this.partAt(Math.min(this.readAt, this.size - 1)); return part ? part[1] - this.readAt : 0; }

  read(start, end) {
    this.readAt = end;
    const part = this.partAt(start);
    if (part && part[1] >= end) return this.bytes.subarray(start, end);
    if (this.error) throw this.error;
    return new Promise((done, fail) => {
      this.waiting.push({ start, end, done, fail });
      const missing = part ? part[1] : start;
      if (missing < this.at || missing > this.at + NEAR) this.load(null, missing);
    });
  }

  async load(reply, from = this.at) {
    const turn = (this.turn = (this.turn || 0) + 1);      // a newer download takes over
    if (!reply) { this.stop?.abort(); this.stop = new AbortController(); }
    const { stop } = this;
    this.running = true;
    this.bytes ||= new Uint8Array(this.size);
    this.at = from;
    let timer, since = performance.now(), got = 0;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), HANGS_AFTER); };
    try {
      alive();
      if (!reply) {
        reply = await fetch(this.links[0], { headers: { Range: `bytes=${from}-` }, signal: stop.signal });
        if (reply.status === 200) this.at = 0;            // it sent everything instead
        else if (reply.status !== 206) throw new Error(`Answered ${reply.status}`);
      }
      const reader = reply.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (turn !== this.turn) return reader.cancel().catch(() => {});
        if (done) break;
        alive();
        this.failed = 0;
        got += value.length;
        this.speed = (got / (performance.now() - since + 1)) * 1000;   // bytes a second
        this.bytes.set(value.subarray(0, this.size - this.at), this.at);
        this.add(this.at, Math.min(this.size, this.at + value.length));
        this.at += value.length;
        // The rest was here already: go and fill a gap instead
        const part = this.partAt(this.at);
        if (part) { stop.abort(); break; }
      }
      if (this.at < this.size && !this.partAt(this.at)) throw new Error("It ended too early");
    } catch (err) {
      if (turn !== this.turn || this.closed) return;
      if (++this.failed >= TRIES) {
        this.running = false;
        this.error = new Error("The video stopped loading. Check your connection, then reload the page.");
        this.waiting.splice(0).forEach((w) => w.fail(this.error));
        return;
      }
      this.links.push(this.links.shift());                // try the other link
      await new Promise((r) => setTimeout(r, 300 * this.failed));
    } finally {
      clearTimeout(timer);
    }
    if (turn !== this.turn || this.closed) return;
    this.running = false;
    if (this.complete) return this.onComplete?.();
    // First what the player is waiting for, then the first gap after it, then any gap
    const gapAfter = (byte) => { const part = this.partAt(byte); return part ? part[1] : byte; };
    const need = this.waiting.at(-1);
    let next = gapAfter(need ? need.start : this.readAt);
    if (next >= this.size) next = gapAfter(0);
    this.load(null, next);
  }

  add(from, to) {
    const all = [...this.parts, [from, to]].sort((a, b) => a[0] - b[0]);
    this.parts = all.reduce((out, [f, t]) => {
      const last = out.at(-1);
      if (last && f <= last[1]) last[1] = Math.max(last[1], t); else out.push([f, t]);
      return out;
    }, []);
    this.waiting = this.waiting.filter((w) => {
      if (!((this.partAt(w.start)?.[1] || 0) >= w.end)) return true;
      w.done(this.bytes.subarray(w.start, w.end));
    });
  }

  // Where the MP4's description ("moov") is: [from, to]. Ask once the player has read it.
  get moov() {
    const view = new DataView(this.bytes.buffer);
    for (let at = 0; this.partAt(at)?.[1] >= at + 16; ) {
      let size = view.getUint32(at);
      if (size === 1) size = Number(view.getBigUint64(at + 8));
      if (size < 8) return null;
      if (view.getUint32(at + 4) === 0x6d6f6f76) return [at, at + size];
      at += size;
    }
    return null;
  }
  // The place of a four-letter name in it, or -1
  find(name) {
    const [from, to] = this.moov || [0, 0], code = [...name].map((c) => c.charCodeAt(0));
    for (let at = from; at < to - 4; at++) if (code.every((c, i) => this.bytes[at + i] === c)) return at;
    return -1;
  }
  // Split into pieces? Those have an "mvex"
  inPieces() { return this.find("mvex") >= 0; }
  // The AV1 settings kept at the top of the file, or null
  av1Header() {
    const at = this.find("av1C");
    if (at < 0) return null;
    const size = new DataView(this.bytes.buffer).getUint32(at - 4);
    return size > 12 && size < 4096 ? this.bytes.slice(at + 8, at - 4 + size) : null;
  }
  get percent() { return this.size ? Math.floor((this.parts.reduce((sum, [from, to]) => sum + to - from, 0) / this.size) * 100) : 0; }

  whenComplete() {
    if (this.complete) return Promise.resolve();
    return (this.completion ||= new Promise((done) => { this.onComplete = done; }));
  }
  close() { this.closed = true; this.turn = -1; this.stop?.abort(); this.bytes = null; }
}
