import path from 'node:path';
import type { DeckFile } from '../s2v';
import { classify, contentTypeFor, pathProblem } from '../files';
import { latestVersion, versionFiles, getVersion } from '../projects';
import { getObject } from '../storage';
import { listUploads } from './uploads';
import type { Version } from '@/db/schema';
import type { SlideIds } from './slides';

interface Entry {
  size: number;
  contentType: string;
  /** text files: loaded content (or loaded lazily from `key`) */
  text?: string;
  /** binary files: bytes once fetched, else fetched from `key` */
  bytes?: Buffer;
  key?: string;
}

const MAX_READ_CHARS = 120_000;

/** In-memory path -> file map the agent edits; binary files stay in the bucket until needed. */
export class Workspace {
  private files = new Map<string, Entry>();
  dirty = false;
  /** stable slide ids per deck file, for the slide tools (see slides.ts) */
  slideIds = new Map<string, SlideIds>();
  entry = 'deck.html';
  baseVersion: number | null = null;

  static async create(projectId: string, baseVersionNumber?: number | null): Promise<Workspace> {
    const ws = new Workspace();
    let base: Version | undefined;
    if (baseVersionNumber) base = await getVersion(projectId, baseVersionNumber);
    if (!base) {
      // default: the latest version that has files (rendered or failed)
      const { listVersions } = await import('../projects');
      for (const v of await listVersions(projectId)) {
        if ((await versionFiles(v.id)).length) {
          base = v;
          break;
        }
      }
    }
    if (base) {
      ws.baseVersion = base.number;
      ws.entry = base.entry;
      for (const f of await versionFiles(base.id)) {
        ws.files.set(f.path, { size: f.size, contentType: f.contentType, key: f.key });
      }
    }
    // uploads are always present and win
    for (const u of await listUploads(projectId)) {
      ws.files.set(u.path, { size: u.size, contentType: u.contentType, key: u.key });
    }
    return ws;
  }

  paths(): string[] {
    return [...this.files.keys()].sort();
  }
  list(): { path: string; size: number }[] {
    return this.paths().map((p) => ({ path: p, size: this.files.get(p)!.size }));
  }
  has(p: string) {
    return this.files.has(p);
  }
  isText(p: string) {
    const e = this.files.get(p);
    return e ? classify(p) === 'source' : false;
  }
  contentType(p: string) {
    return this.files.get(p)?.contentType ?? contentTypeFor(p);
  }

  async readText(p: string): Promise<string> {
    const e = this.files.get(p);
    if (!e) throw new Error(`no such file: ${p}`);
    if (e.text === undefined) e.text = (await getObject(e.key!)).toString('utf8');
    return e.text;
  }
  async readBytes(p: string): Promise<Buffer> {
    const e = this.files.get(p);
    if (!e) throw new Error(`no such file: ${p}`);
    if (e.bytes) return e.bytes;
    if (e.text !== undefined) return Buffer.from(e.text, 'utf8');
    e.bytes = await getObject(e.key!);
    return e.bytes;
  }

  write(p: string, content: string) {
    const problem = pathProblem(p);
    if (problem) throw new Error(`bad path "${p}": ${problem}`);
    if (p.startsWith('assets/') && this.files.get(p)?.key?.includes('/uploads/')) {
      throw new Error(`"${p}" is a user upload; it cannot be overwritten from here. Use another path.`);
    }
    this.files.set(p, { size: Buffer.byteLength(content), contentType: contentTypeFor(p), text: content });
    this.dirty = true;
  }
  /** Add a generated binary (fonts) without marking the workspace dirty. */
  putBytes(p: string, bytes: Buffer) {
    this.files.set(p, { size: bytes.length, contentType: contentTypeFor(p), bytes });
  }
  setText(p: string, content: string) {
    this.files.set(p, { size: Buffer.byteLength(content), contentType: contentTypeFor(p), text: content });
  }
  delete(p: string) {
    if (this.files.get(p)?.key?.includes('/uploads/')) throw new Error(`"${p}" is a user upload; delete it in the Assets tab instead.`);
    if (!this.files.delete(p)) throw new Error(`no such file: ${p}`);
    this.dirty = true;
  }

  deleteAny(p: string) {
    if (!this.files.delete(p)) throw new Error(`no such file: ${p}`);
    this.dirty = true;
  }

  async edit(p: string, oldS: string, newS: string, replaceAll = false, allowUploads = false): Promise<number> {
    if (!this.isText(p)) throw new Error(`${p} is not a text file`);
    const cur = await this.readText(p);
    if (!oldS) throw new Error('old_string is empty');
    if (oldS === newS) throw new Error('old_string and new_string are identical');
    const count = cur.split(oldS).length - 1;
    if (count === 0) throw new Error(`old_string not found in ${p}. Read the file again and copy the text exactly (whitespace included).`);
    if (count > 1 && !replaceAll) throw new Error(`old_string occurs ${count} times in ${p}; add surrounding context to make it unique, or pass replace_all.`);
    const next = replaceAll ? cur.split(oldS).join(newS) : cur.replace(oldS, () => newS);
    if (allowUploads) this.setText(p, next);
    else this.write(p, next);
    this.dirty = true;
    return replaceAll ? count : 1;
  }

  /** Every file as a deck file for the s2v service. `skip` drops paths (e.g. a stale fonts.css). */
  async deckFiles(skip: (p: string) => boolean = () => false): Promise<DeckFile[]> {
    const out: DeckFile[] = [];
    for (const p of this.paths()) {
      if (skip(p)) continue;
      if (this.isText(p)) out.push({ path: p, content: await this.readText(p), encoding: 'utf8' });
      else out.push({ path: p, content: (await this.readBytes(p)).toString('base64'), encoding: 'base64' });
    }
    return out;
  }

  maxReadChars = MAX_READ_CHARS;
  extOf(p: string) {
    return path.posix.extname(p).toLowerCase();
  }
}

export { latestVersion };
