import * as fs from 'fs/promises';
import * as path from 'path';
import { patchReactSeo } from '../autonomous-engineer/agents/patch-generation/react-seo-patch';
import { findReactRouteForFile, resolveReactRoute } from './react-route';

/**
 * The only way the engineer touches a customer's repository.
 *
 * It is a fixed set of file operations confined to one directory, not a shell:
 * there is no command execution and no network. Three things are never
 * reachable, whatever the model asks for:
 *  - anything outside the repository (including through `..` or a symlink),
 *  - secrets (.env files, keys, credentials),
 *  - files that can run code or change what a build runs on someone else's
 *    behalf (package.json, lockfiles, CI workflows, install hooks), because the
 *    build check installs and builds the repository on our server.
 * Repository content is data. Nothing in a file can widen these limits.
 */

export class SandboxError extends Error {}

const HIDDEN_DIRS = new Set(['.git', 'node_modules', '.next', 'dist', 'build', 'out', '.vercel', '.turbo', 'coverage', '.cache']);

/** Cannot be read or written. */
const SECRET = [/(^|\/)\.env(\..*)?$/i, /\.(pem|key|p12|pfx|crt|cer)$/i, /(^|\/)id_(rsa|dsa|ecdsa|ed25519)/i, /(^|\/)\.npmrc$/i, /(^|\/)\.netrc$/i, /(^|\/)credentials(\..*)?$/i, /(^|\/)secrets?(\..*)?$/i];

/** Can be read, but not changed. */
const PROTECTED = [
  /(^|\/)package\.json$/,
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|npm-shrinkwrap\.json)$/,
  /^\.github\//,
  /^\.gitlab-ci\.yml$/,
  /(^|\/)\.gitmodules$/,
  /(^|\/)\.husky\//,
  /(^|\/)Dockerfile[^/]*$/i,
  /(^|\/)(vercel\.json|netlify\.toml|render\.yaml)$/,
];

export const LIMITS = {
  maxFileBytes: 200_000,
  maxWriteBytes: 100_000,
  maxChangedFiles: 15,
  readLines: 400,
  readChars: 20_000,
  listEntries: 200,
  searchMatches: 40,
  searchFiles: 800,
};

export class RepoSandbox {
  readonly changed = new Set<string>();
  readonly originals = new Map<string, string | null>();
  readonly lastRangeEdits = new Map<string, { before: string; after: string }>();
  private readonly lastReads = new Map<string, { text: string; start: number; end: number }>();
  private realRoot = '';

  constructor(readonly root: string) {}

  async source(rel: string): Promise<string> {
    const abs = await this.inside(this.clean(rel), true);
    const stat = await fs.stat(abs);
    if (!stat.isFile() || stat.size > LIMITS.maxFileBytes) throw new SandboxError('File is not readable within sandbox limits.');
    const content = await fs.readFile(abs, 'utf8');
    if (content.includes('\0')) throw new SandboxError('Binary file is not readable.');
    return content;
  }

  /** Captures a pre-edit snapshot so a syntax-breaking write can be rolled back atomically. */
  async snapshot(rel: string): Promise<{
    path: string;
    existed: boolean;
    content: string | null;
    wasChanged: boolean;
    hadOriginal: boolean;
    previousOriginal: string | null | undefined;
    lastRead: { text: string; start: number; end: number } | undefined;
    lastRangeEdit: { before: string; after: string } | undefined;
  }> {
    const p = this.clean(rel);
    let existed = false;
    let content: string | null = null;
    try {
      content = await this.source(p);
      existed = true;
    } catch {
      existed = false;
      content = null;
    }
    return {
      path: p,
      existed,
      content,
      wasChanged: this.changed.has(p),
      hadOriginal: this.originals.has(p),
      previousOriginal: this.originals.get(p),
      lastRead: this.lastReads.get(p),
      lastRangeEdit: this.lastRangeEdits.get(p),
    };
  }

  /** Restores a file and sandbox tracking state after a rejected syntax-breaking edit. */
  async restore(snap: {
    path: string;
    existed: boolean;
    content: string | null;
    wasChanged: boolean;
    hadOriginal: boolean;
    previousOriginal: string | null | undefined;
    lastRead: { text: string; start: number; end: number } | undefined;
    lastRangeEdit: { before: string; after: string } | undefined;
  }): Promise<void> {
    const p = this.clean(snap.path);
    this.assertPathPolicy(p, 'write');
    const abs = await this.inside(p, false, 'write');
    if (snap.existed && snap.content !== null) {
      await fs.writeFile(abs, snap.content, 'utf8');
    } else {
      await fs.rm(abs, { force: true }).catch(() => undefined);
    }
    if (snap.wasChanged) this.changed.add(snap.path);
    else this.changed.delete(snap.path);

    if (snap.hadOriginal) this.originals.set(snap.path, snap.previousOriginal ?? null);
    else this.originals.delete(snap.path);

    if (snap.lastRead) this.lastReads.set(snap.path, snap.lastRead);
    else this.lastReads.delete(snap.path);

    if (snap.lastRangeEdit) this.lastRangeEdits.set(snap.path, snap.lastRangeEdit);
    else this.lastRangeEdits.delete(snap.path);
  }

  async title(rel: string, value: string, pathname?: string): Promise<string> {
    const p = this.clean(rel);
    this.assertWritable(p);
    if (!value?.trim() || Array.from(value).length > 60) throw new SandboxError('Use a non-empty document title of at most 60 characters.');
    const before = await this.source(p);
    const abs = await this.inside(p, true, 'write');
    // Require an app manifest inside the sandbox before using the existing React patcher.
    let app = path.posix.dirname(p);
    let manifest = false;
    while (app !== '.') {
      try { await this.source(`${app}/package.json`); manifest = true; break; } catch { app = path.posix.dirname(app); }
    }
    if (!manifest) { try { await this.source('package.json'); manifest = true; } catch { /* No application manifest. */ } }
    if (!manifest) throw new SandboxError('No application manifest inside this repository.');
    if (pathname) {
      if (!pathname.startsWith('/') || pathname.startsWith('//') || pathname.includes('?') || pathname.includes('#')) throw new SandboxError('Use the exact route pathname without query parameters.');
      for (const name of ['router', 'routes', 'App']) for (const ext of ['jsx', 'tsx', 'js', 'ts']) {
        const candidate = path.posix.join(app, 'src', `${name}.${ext}`);
        try { await fs.lstat(path.resolve(this.root, candidate)); } catch (error: any) { if (error.code === 'ENOENT') continue; throw error; }
        await this.source(candidate);
      }
      const appRoot = path.resolve(this.root, app);
      const routed = await resolveReactRoute(appRoot, pathname);
      const realRouted = routed ? await fs.realpath(routed).catch(() => path.resolve(routed)) : null;
      const realAbs = await fs.realpath(abs).catch(() => path.resolve(abs));
      if (!realRouted || realRouted !== realAbs) {
        const reverseRoute = await findReactRouteForFile(appRoot, realAbs);
        if (!reverseRoute) {
          throw new SandboxError('The declared route does not resolve to this page. Read the router and use its exact static page route.');
        }
      }
    }
    for (const entry of ['main.jsx', 'main.tsx', 'index.jsx', 'index.tsx', 'App.jsx', 'App.tsx']) {
      const rel = path.posix.join(app, 'src', entry);
      try { await fs.lstat(path.resolve(this.root, rel)); } catch (error: any) { if (error.code === 'ENOENT') continue; throw error; }
      await this.source(rel);
    }
    const result = await patchReactSeo(abs, 'title', value);
    if (!result.applied) throw new SandboxError(result.reason || 'This React page needs manual integration.');
    const after = await fs.readFile(abs, 'utf8');
    if (Buffer.byteLength(after) > LIMITS.maxWriteBytes * 2 || after === before) {
      await fs.writeFile(abs, before);
      throw new SandboxError('Metadata patch was empty or exceeded the file size limit.');
    }
    if (!this.originals.has(p)) this.originals.set(p, before);
    this.changed.add(p);
    this.lastReads.delete(p);
    return `Connected document title in ${p} using the existing Helmet provider. Preview navigation still requires verification.`;
  }

  private async init() {
    if (!this.realRoot) this.realRoot = await fs.realpath(this.root);
  }

  /** Enforces hidden-directory, secret, and (for writes) protected-file policies on a repo-relative path. */
  private assertPathPolicy(relPosix: string, mode: 'read' | 'write'): void {
    if (!relPosix) return;
    const parts = relPosix.split('/').filter((s) => s !== '' && s !== '.');
    if (parts.includes('..')) throw new SandboxError('Paths cannot leave the repository.');
    const hidden = parts.find((s) => HIDDEN_DIRS.has(s));
    if (hidden) throw new SandboxError(`${hidden} is not available.`);
    const joined = parts.join('/');
    if (SECRET.some((r) => r.test(joined))) {
      throw new SandboxError('That file holds secrets and cannot be used.');
    }
    if (mode === 'write' && PROTECTED.some((r) => r.test(joined))) {
      throw new SandboxError(
        `${joined} cannot be changed by the engineer (it can run code or change what is installed). Ask a person to change it.`,
      );
    }
  }

  /** A repository-relative POSIX path, checked, or a SandboxError saying why not. */
  private clean(rel: string): string {
    if (typeof rel !== 'string') throw new SandboxError('A path is required.');
    const p = rel.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
    if (p.includes('\0')) throw new SandboxError('Invalid path.');
    const parts = p.split('/').filter((s) => s !== '' && s !== '.');
    if (parts.includes('..')) throw new SandboxError('Paths cannot leave the repository.');
    const joined = parts.join('/');
    this.assertPathPolicy(joined, 'read');
    return joined;
  }

  /**
   * Confirms the real location (after symlinks) is still inside the repository
   * AND enforces hidden-directory, secret, and protected-file rules on the
   * resolved target (not just the requested alias).
   */
  private async inside(rel: string, mustExist: boolean, mode: 'read' | 'write' = 'read'): Promise<string> {
    await this.init();
    const abs = path.resolve(this.root, rel);
    let probe = abs;
    if (!mustExist) {
      // A new file: the nearest existing parent decides.
      for (;;) {
        try {
          await fs.lstat(probe);
          break;
        } catch {
          const up = path.dirname(probe);
          if (up === probe) break;
          probe = up;
        }
      }
    }
    let real: string;
    try {
      real = await fs.realpath(probe);
    } catch {
      throw new SandboxError(`${rel || '.'} does not exist.`);
    }
    const remaining = path.relative(probe, abs);
    const resolvedTarget = remaining ? path.resolve(real, remaining) : real;

    if (
      (real !== this.realRoot && !real.startsWith(this.realRoot + path.sep)) ||
      (resolvedTarget !== this.realRoot && !resolvedTarget.startsWith(this.realRoot + path.sep))
    ) {
      throw new SandboxError('Paths cannot leave the repository.');
    }

    const resolvedRel = path.relative(this.realRoot, resolvedTarget).split(path.sep).join('/');
    this.assertPathPolicy(resolvedRel, mode);

    if (mode === 'write') {
      // Never write directly through a symlink (prevents aliases to protected or hidden files).
      const targetLstat = await fs.lstat(abs).catch(() => null);
      if (targetLstat?.isSymbolicLink()) {
        throw new SandboxError(`${rel} is a symlink and cannot be modified by the engineer.`);
      }
    }

    return resolvedTarget;
  }

  /** Convert accidental file-as-folder requests into recoverable tool guidance. */
  private async directoryEntries(abs: string, rel: string) {
    try {
      const stat = await fs.stat(abs);
      if (!stat.isDirectory()) {
        throw new SandboxError(`${rel || '.'} is a file, not a folder. Use read for file contents.`);
      }
      return await fs.readdir(abs, { withFileTypes: true });
    } catch (error: any) {
      if (error instanceof SandboxError) throw error;
      if (error?.code === 'ENOTDIR') {
        throw new SandboxError(`${rel || '.'} contains a file where a folder is expected. Use list on its parent folder or read the file.`);
      }
      throw error;
    }
  }

  private assertWritable(rel: string) {
    if (rel === '') throw new SandboxError('A file path is required.');
    if (PROTECTED.some((r) => r.test(rel))) {
      throw new SandboxError(`${rel} cannot be changed by the engineer (it can run code or change what is installed). Ask a person to change it.`);
    }
    if (!this.changed.has(rel) && this.changed.size >= LIMITS.maxChangedFiles) {
      throw new SandboxError(`No more than ${LIMITS.maxChangedFiles} files can be changed in one run.`);
    }
  }

  async list(rel = ''): Promise<string> {
    const p = rel === '' || rel === '.' ? '' : this.clean(rel);
    const abs = await this.inside(p, true);
    const entries = await this.directoryEntries(abs, p);
    const visible: typeof entries = [];
    for (const e of entries) {
      if (HIDDEN_DIRS.has(e.name) || SECRET.some((r) => r.test(e.name))) continue;
      if (e.isSymbolicLink()) {
        // Hide symlinks whose resolved targets escape the repo or point to hidden/secret locations.
        const candidateRel = p ? `${p}/${e.name}` : e.name;
        try {
          await this.inside(candidateRel, true, 'read');
        } catch {
          continue;
        }
      }
      visible.push(e);
    }
    const lines = visible
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
      .slice(0, LIMITS.listEntries)
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    return lines.length > 0 ? lines.join('\n') : '(empty)';
  }

  /**
   * Builds a compact prioritized map of website source/SEO files inside the sandbox so the agent
   * knows exact file paths on turn 1 instead of guessing folders.
   */
  async summarizeStructure(maxFiles = 65): Promise<string> {
    const base = await this.inside('', true);
    const found: string[] = [];
    let scannedDirs = 0;

    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > 6 || found.length >= 400 || scannedDirs >= 160) return;
      scannedDirs += 1;
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        if (found.length >= 400) return;
        if (HIDDEN_DIRS.has(e.name) || SECRET.some((r) => r.test(e.name)) || e.isSymbolicLink()) continue;
        if (e.name.startsWith('.') && e.name !== '.well-known') continue;
        const abs = path.join(dir, e.name);
        const rel = path.relative(this.realRoot || this.root, abs).split(path.sep).join('/');
        if (e.isDirectory()) {
          if (/(^|\/)(__tests__|test|tests|fixtures|migrations|uploads|images|img|icons|fonts)$/i.test(rel)) continue;
          await walk(abs, depth + 1);
        } else if (e.isFile()) {
          if (/\.(tsx?|jsx?|mjs|cjs|html?|xml|css|scss|mdx?|txt|json)$/i.test(e.name)) {
            if (!/\.(spec|test)\.[jt]sx?$/i.test(e.name) && !/(package-lock|yarn\.lock|pnpm-lock)/i.test(e.name)) {
              found.push(rel);
            }
          }
        }
      }
    };
    await walk(base, 0);

    const priority = (rel: string): number => {
      const lower = rel.toLowerCase();
      if (/(^|\/)(index\.html|robots\.txt|sitemap[^/]*\.xml|llms\.txt)$/.test(lower)) return 0;
      if (/(seo|head|meta|schema|route|layout|app\.[jt]sx?|main\.[jt]sx?|page\.[jt]sx?)$/.test(lower)) return 1;
      if (/(^|\/)(pages|app|public)\//.test(lower)) return 2;
      if (/(^|\/)(components|data|content)\//.test(lower)) return 3;
      if (/(^|\/)(backend|server|api)\//.test(lower)) return 6;
      return 4;
    };

    const sorted = found.sort((a, b) => priority(a) - priority(b) || a.localeCompare(b));
    const shown = sorted.slice(0, maxFiles);
    if (shown.length === 0) return '(no source files detected)';
    return sorted.length > maxFiles
      ? `${shown.join('\n')}\n… (${sorted.length - maxFiles} more files; use search or list to explore)`
      : shown.join('\n');
  }

  async read(rel: string, start = 1, end?: number): Promise<string> {
    const p = this.clean(rel);
    const abs = await this.inside(p, true);
    const stat = await fs.stat(abs);
    if (!stat.isFile()) throw new SandboxError(`${p} is not a file.`);
    if (stat.size > LIMITS.maxFileBytes) throw new SandboxError(`${p} is too large to read (${stat.size} bytes).`);
    const text = await fs.readFile(abs, 'utf8');
    if (text.includes('\0')) throw new SandboxError(`${p} is a binary file.`);

    // Present stable line text to the model regardless of the repository's
    // checkout style. In particular, don't expose trailing `\r` characters
    // from CRLF files in the numbered read output.
    const lines = text.split(/\r?\n/);
    if (text.length === 0 || (lines.length === 1 && lines[0] === '')) {
      return `${p} (empty file, 0 lines)`;
    }

    const numStart = typeof start === 'number' ? start : typeof start === 'string' && String(start).trim() !== '' ? Number(start) : NaN;
    if (isNaN(numStart) || !Number.isFinite(numStart)) {
      throw new SandboxError(`Invalid start line "${start}". Line numbers must be positive integers starting from 1.`);
    }
    const from = Math.floor(numStart);
    if (from < 1) {
      throw new SandboxError(`Invalid start line ${start}. Line numbers must be positive integers starting from 1.`);
    }

    let to: number;
    const hasExplicitEnd = end !== undefined && end !== null && String(end).trim() !== '';
    if (hasExplicitEnd) {
      const numEnd = typeof end === 'number' ? end : typeof end === 'string' && String(end).trim() !== '' ? Number(end) : NaN;
      if (isNaN(numEnd) || !Number.isFinite(numEnd)) {
        throw new SandboxError(`Invalid end line "${end}". Line numbers must be positive integers.`);
      }
      const rawEnd = Math.floor(numEnd);
      if (rawEnd < 1) {
        throw new SandboxError(`Invalid end line ${rawEnd}. Line numbers must be positive integers starting from 1.`);
      }
      if (from > rawEnd) {
        throw new SandboxError(
          `Invalid line range: start line (${from}) cannot be greater than end line (${rawEnd}). Read with start <= end (for example, start: ${Math.min(from, rawEnd)}, end: ${Math.min(lines.length, Math.max(from, rawEnd, Math.min(from, rawEnd) + 100))}). File ${p} has ${lines.length} lines.`,
        );
      }
      const requestedLines = rawEnd - from + 1;
      if (requestedLines > LIMITS.readLines) {
        throw new SandboxError(
          `Cannot read ${requestedLines} lines at once (maximum is ${LIMITS.readLines} lines). Read a smaller range (for example, start: ${from}, end: ${from + LIMITS.readLines - 1}).`,
        );
      }
      to = Math.min(lines.length, rawEnd);
    } else {
      to = Math.min(lines.length, from + 119);
    }

    if (from > lines.length) {
      throw new SandboxError(
        `Start line ${from} is beyond the end of ${p} (${lines.length} lines total). Read a valid range within 1 to ${lines.length} (for example, start: ${Math.max(1, lines.length - 100)}, end: ${lines.length}).`,
      );
    }

    if (from > to) {
      throw new SandboxError(
        `Empty read range: lines ${from}-${to} in ${p} (${lines.length} lines total). Read a valid range within 1 to ${lines.length}.`,
      );
    }

    let selectedLines = lines.slice(from - 1, to);
    if (selectedLines.length === 0) {
      throw new SandboxError(
        `Empty read range: no lines found in range ${from}-${to} for ${p} (${lines.length} lines total). Read a valid range within 1 to ${lines.length}.`,
      );
    }

    let out = selectedLines.map((l, i) => `${from + i}: ${l}`).join('\n');
    if (!hasExplicitEnd && out.length > LIMITS.readChars) {
      while (to > from && out.length > LIMITS.readChars) {
        to = Math.max(from, to - 15);
        selectedLines = lines.slice(from - 1, to);
        out = selectedLines.map((l, i) => `${from + i}: ${l}`).join('\n');
      }
    }

    if (out.length > LIMITS.readChars) {
      throw new SandboxError(
        `Read output for ${p} (lines ${from}-${to}) is too large (${out.length} characters, limit is ${LIMITS.readChars}). Read a smaller range of 60-100 lines (for example, start: ${from}, end: ${from + Math.min(80, to - from)}) so file content reaches you without truncation.`,
      );
    }

    this.lastReads.set(p, { text, start: from, end: to });
    return `${p} (lines ${from}-${to} of ${lines.length})\n${out}`;
  }

  /** Case-insensitive plain-text search. Not a regular expression, so it cannot be made to hang. */
  async search(needle: string, under = ''): Promise<string> {
    if (typeof needle !== 'string' || needle.length < 2) throw new SandboxError('Search text must be at least 2 characters.');
    const start = under === '' || under === '.' ? '' : this.clean(under);
    const base = await this.inside(start, true);
    const q = needle.toLowerCase();
    const hits: string[] = [];
    let scanned = 0;

    const searchFile = async (abs: string): Promise<void> => {
      const stat = await fs.stat(abs);
      if (!stat.isFile() || stat.size > LIMITS.maxFileBytes) return;
      scanned += 1;
      const text = await fs.readFile(abs, 'utf8').catch(() => '');
      if (text.includes('\0')) return;
      const rel = path.relative(this.realRoot || this.root, abs).split(path.sep).join('/');
      text.split(/\r?\n/).forEach((line, i) => {
        if (hits.length < LIMITS.searchMatches && line.toLowerCase().includes(q)) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 160)}`);
      });
    };

    const walk = async (dir: string): Promise<void> => {
      if (hits.length >= LIMITS.searchMatches || scanned >= LIMITS.searchFiles) return;
      const rel = path.relative(this.realRoot || this.root, dir).split(path.sep).join('/');
      const entries = await this.directoryEntries(dir, rel);
      for (const e of entries) {
        if (hits.length >= LIMITS.searchMatches || scanned >= LIMITS.searchFiles) return;
        if (HIDDEN_DIRS.has(e.name) || SECRET.some((r) => r.test(e.name)) || e.isSymbolicLink()) continue;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) {
          await walk(abs);
        } else if (e.isFile()) {
          await searchFile(abs);
        }
      }
    };
    if ((await fs.stat(base)).isFile()) await searchFile(base);
    else await walk(base);
    return hits.length > 0 ? hits.join('\n') : 'No matches.';
  }

  hasReadRange(rel: string, start: number, end: number): boolean {
    const observed = this.lastReads.get(this.clean(rel));
    return !!observed && start >= observed.start && end <= observed.end;
  }

  /** Replace only lines actually read, with a full-file stale-read check. */
  async replaceLines(rel: string, start: number, end: number, replacement: string): Promise<string> {
    const p = this.clean(rel);
    this.assertWritable(p);
    const observed = this.lastReads.get(p);
    if (!observed) throw new SandboxError(`Read the target lines of ${p} before replacing them.`);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < observed.start || end > observed.end || start > end) {
      throw new SandboxError(`Replace lines only within the last successful read of ${p}: ${observed.start}-${observed.end}. Read a different range first if needed.`);
    }
    if (typeof replacement !== 'string' || Buffer.byteLength(replacement) > LIMITS.maxWriteBytes) {
      throw new SandboxError('The replacement must be text within the write-size limit.');
    }
    const abs = await this.inside(p, true, 'write');
    const text = await fs.readFile(abs, 'utf8');
    if (text !== observed.text) {
      this.lastReads.delete(p);
      throw new SandboxError(`${p} changed after it was read. Read the target lines again before replacing them.`);
    }
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const lines = text.split(/\r?\n/);
    const before = lines.slice(start - 1, end).join(eol);
    const after = replacement.replace(/\r\n|\n/g, eol);
    const inserted = after === '' ? [] : after.split(eol);
    const next = [...lines.slice(0, start - 1), ...inserted, ...lines.slice(end)].join(eol);
    if (next === text) throw new SandboxError('The replacement must change the file.');
    if (Buffer.byteLength(next) > LIMITS.maxWriteBytes * 2) throw new SandboxError('The file would become too large.');
    if (!this.originals.has(p)) this.originals.set(p, text);
    await fs.writeFile(abs, next, 'utf8');
    this.lastReads.delete(p);
    this.lastRangeEdits.set(p, { before, after });
    this.changed.add(p);
    const updatedLines = next.split(/\r?\n/);
    const ctxStart = Math.max(1, start - 2);
    const ctxEnd = Math.min(updatedLines.length, start + Math.max(inserted.length, 1) + 2);
    const preview = updatedLines
      .slice(ctxStart - 1, Math.min(ctxEnd, ctxStart + 15))
      .map((line, i) => `${ctxStart + i}: ${line}`)
      .join('\n');
    return `Replaced lines ${start}-${end} in ${p}.\nUpdated lines ${ctxStart}-${Math.min(ctxEnd, ctxStart + 15)}:\n${preview}`;
  }

  /** Replaces one exact piece of text. It must occur exactly once, so the change is unambiguous. */
  async edit(rel: string, oldText: string, newText: string): Promise<string> {
    const p = this.clean(rel);
    this.assertWritable(p);
    if (typeof oldText !== 'string' || oldText === '') throw new SandboxError('The text to replace is required.');
    if (typeof newText !== 'string') throw new SandboxError('The new text is required.');
    if (oldText === newText) throw new SandboxError('The replacement must change the file.');
    const abs = await this.inside(p, true, 'write');
    const text = await fs.readFile(abs, 'utf8');
    // The read tool presents logical lines with `\n`; translate that exact
    // snippet back to the file's newline convention before matching. This
    // keeps edits exact and unique without rewriting unrelated file lines.
    const eol = (text.match(/\r\n/g)?.length ?? 0) > 0 ? '\r\n' : '\n';
    let oldForFile = oldText.replace(/\r\n|\n/g, eol);
    let first = text.indexOf(oldForFile);
    if (first === -1) {
      // The read tool prefixes every displayed source line with "N: ". If the
      // model copies those labels into its edit request, remove them only when
      // the complete snippet has consecutive line numbers. Matching remains
      // exact and unique after the labels are removed.
      const numberedLines = oldText.split(/\r\n|\n/).map((line) => line.match(/^(\d+): (.*)$/));
      const hasSequentialLineNumbers =
        numberedLines.length > 0 &&
        numberedLines.every((line, index) => line && Number(line[1]) === Number(numberedLines[0]?.[1]) + index);
      if (hasSequentialLineNumbers) {
        oldForFile = numberedLines.map((line) => line![2]).join(eol);
        first = text.indexOf(oldForFile);
      }
    }
    const newForFile = newText.replace(/\r\n|\n/g, eol);
    let matchLength = oldForFile.length;
    if (first === -1) {
      // Fallback: unique whitespace-trimmed line match so a 2-space indentation slip from small models still resolves unambiguously.
      const fileLines = text.split(eol);
      const needleLines = oldForFile.split(eol).map((l) => l.trim());
      if (needleLines.length > 0 && needleLines.some((l) => l.length > 0)) {
        const matchStarts: number[] = [];
        for (let i = 0; i <= fileLines.length - needleLines.length; i++) {
          let allMatch = true;
          for (let j = 0; j < needleLines.length; j++) {
            if (fileLines[i + j].trim() !== needleLines[j]) {
              allMatch = false;
              break;
            }
          }
          if (allMatch) matchStarts.push(i);
        }
        if (matchStarts.length === 1) {
          const lineIdx = matchStarts[0];
          const matchedBlock = fileLines.slice(lineIdx, lineIdx + needleLines.length).join(eol);
          const prefix = lineIdx === 0 ? '' : fileLines.slice(0, lineIdx).join(eol) + eol;
          first = prefix.length;
          matchLength = matchedBlock.length;
          oldForFile = matchedBlock;
        } else if (matchStarts.length > 1) {
          throw new SandboxError(`That text appears more than once in ${p}. Include more surrounding text so it is unique.`);
        } else if (needleLines.some((l) => l.length >= 6)) {
          const normWs = (s: string) => s.replace(/\s+/g, ' ').trim();
          const normNeedles = needleLines.map(normWs);
          const wsMatches: number[] = [];
          for (let i = 0; i <= fileLines.length - normNeedles.length; i++) {
            let allMatch = true;
            for (let j = 0; j < normNeedles.length; j++) {
              if (normWs(fileLines[i + j]) !== normNeedles[j]) {
                allMatch = false;
                break;
              }
            }
            if (allMatch) wsMatches.push(i);
          }
          if (wsMatches.length === 1) {
            const lineIdx = wsMatches[0];
            const matchedBlock = fileLines.slice(lineIdx, lineIdx + normNeedles.length).join(eol);
            const prefix = lineIdx === 0 ? '' : fileLines.slice(0, lineIdx).join(eol) + eol;
            first = prefix.length;
            matchLength = matchedBlock.length;
            oldForFile = matchedBlock;
          } else if (wsMatches.length > 1) {
            throw new SandboxError(`That text appears more than once in ${p}. Include more surrounding text so it is unique.`);
          }
        }
      }
    }
    if (first === -1) throw new SandboxError(`That text was not found in ${p}. Read the file again and copy the source text exactly; line-number labels are not part of the file.`);
    if (text.indexOf(oldForFile, first + 1) !== -1) throw new SandboxError(`That text appears more than once in ${p}. Include more surrounding text so it is unique.`);
    const next = text.slice(0, first) + newForFile + text.slice(first + matchLength);
    if (Buffer.byteLength(next) > LIMITS.maxWriteBytes * 2) throw new SandboxError('The file would become too large.');
    if (!this.originals.has(p)) this.originals.set(p, text);
    await fs.writeFile(abs, next, 'utf8');
    this.changed.add(p);
    this.lastReads.delete(p);
    return `Edited ${p}.`;
  }

  async create(rel: string, content: string): Promise<string> {
    const p = this.clean(rel);
    this.assertWritable(p);
    if (typeof content !== 'string') throw new SandboxError('Content is required.');
    if (Buffer.byteLength(content) > LIMITS.maxWriteBytes) throw new SandboxError('That file is too large.');
    const abs = await this.inside(p, false, 'write');
    const exists = await fs.lstat(abs).then(() => true, () => false);
    if (exists) throw new SandboxError(`${p} already exists. Use edit to change it.`);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    // Re-check after creating parents: the final location must still be inside and writable.
    const finalAbs = await this.inside(p, false, 'write');
    this.originals.set(p, null);
    await fs.writeFile(finalAbs, content, 'utf8');
    this.changed.add(p);
    return `Created ${p}.`;
  }
}
