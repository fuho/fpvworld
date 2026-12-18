import { inflateSync } from "fflate";
type Frame = { data: Uint8Array; packed: Blob; year: number };
const group = 8;

// Independent blocks allow reverse scrub without replaying geological time.
// Blob snapshots backstop interrupted OPFS writes and private windows.
export class EpochStore {
  frames: Frame[] = [];
  private chunks = new Map<number, Promise<Uint8Array[]>>();
  private offsets = [0];
  private disk?: File;
  private pending?: Promise<void>;
  constructor(
    private key: string,
    private invalidate: () => void,
  ) {}
  append(frame: Frame) {
    const list = this.frames;
    list.push(frame);
    this.offsets.push(this.offsets.at(-1)! + frame.packed.size);
    if (list.length > 3) list[list.length - 3].data = new Uint8Array();
  }
  finish() {
    this.pending ??= this.persist();
  }
  private async persist() {
    try {
      const dir = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle("worldbuilder-v6", { create: true });
      const handle = await dir.getFileHandle(this.key + "-history", {
        create: true,
      });
      const stream = await handle.createWritable();
      for (let i = 0; i < this.frames.length; i += group)
        await stream.write(
          new Blob(this.frames.slice(i, i + group).map((f) => f.packed)),
        );
      await stream.close();
      const file = await handle.getFile();
      if (file.size === this.offsets.at(-1)) {
        this.disk = file;
        document.getElementById("viewport")!.dataset.archive = String(
          file.size,
        );
        this.invalidate();
      }
    } catch {
      /* Seek into Blob snapshots if OPFS is unavailable. */
    }
  }
  get bytes() {
    return this.frames.reduce((s, f) => s + f.data.byteLength, 0);
  }
  get stored() {
    return this.disk?.size ?? 0;
  }
  private async load(block: number) {
    const start = block * group;
    const list = this.frames.slice(start, start + group);
    const begin = this.offsets[start];
    let bytes: ArrayBuffer | undefined;
    try {
      bytes = await this.disk
        ?.slice(begin, this.offsets[start + list.length])
        .arrayBuffer();
    } catch {
      this.disk = undefined;
    }
    bytes ??= await new Blob(list.map((f) => f.packed)).arrayBuffer();
    const data: Uint8Array[] = [];
    for (let i = 0; i < list.length; i++) {
      const v = inflateSync(
        new Uint8Array(
          bytes,
          this.offsets[start + i] - begin,
          list[i].packed.size,
        ),
      );
      if (i) for (let k = 0; k < v.length; k++) v[k] ^= data[i - 1][k];
      data.push(v);
    }
    return data;
  }
  seek(i: number) {
    const block = Math.floor(i / group);
    if (this.chunks.has(block)) return;
    for (const other of this.chunks.keys()) {
      if (Math.abs(block - other) <= 2) continue;
      this.chunks.delete(other);
      for (let j = other * group; j < (other + 1) * group; j++) {
        if (j > 0 && j < this.frames.length - 2)
          this.frames[j].data = new Uint8Array();
      }
    }
    const job = this.load(block);
    this.chunks.set(block, job);
    void job.then((values) => {
      if (this.chunks.get(block) !== job) return;
      values.forEach((v, j) => (this.frames[block * group + j].data = v));
      this.invalidate();
    });
  }
}
