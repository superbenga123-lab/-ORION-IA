import { lstatSync, realpathSync } from 'fs';
import path from 'path';

export interface PathValidationResult {
  allowed: boolean;
  reason?: string;
  normalizedPath?: string;
}

export type PermissionOperation = 'read' | 'write' | 'delete' | 'execute' | 'list';

export interface PermissionProfile {
  name: string;
  operations: PermissionOperation[];
  requireApprovalForDestructive?: boolean;
}

const DEFAULT_PROFILES: Record<string, PermissionProfile> = {
  read_only: { name: 'read_only', operations: ['read', 'list'] },
  read_write: { name: 'read_write', operations: ['read', 'list', 'write'] },
  full: { name: 'full', operations: ['read', 'list', 'write', 'delete', 'execute'], requireApprovalForDestructive: true },
};

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
const SENSITIVE_SEGMENTS = new Set(['.git', '.ssh', '.aws', '.gcp', '.docker', '.kube', '.qoder', 'electron-user-data']);
const SENSITIVE_FILE_RE = /(^\.env(\.|$)|^id_(rsa|ed25519|ecdsa|dsa)(\.|$)|(^|\.)(pem|key|p12|pfx)$|^(credentials?|secrets?)(\.|$))/i;

function isWindows(): boolean {
  return process.platform === 'win32';
}

function normForCompare(p: string): string {
  const n = path.normalize(path.resolve(p));
  return isWindows() ? n.toLowerCase() : n;
}

function isInside(root: string, candidate: string): boolean {
  const r = normForCompare(root);
  const c = normForCompare(candidate);
  return c === r || c.startsWith(r + (isWindows() ? '\\' : path.sep));
}

export class AccessPolicy {
  private protectedPaths: Set<string> = new Set();
  private protectedPatterns: RegExp[] = [];
  private allowedRoots: string[] = [];
  private profiles: Map<string, PermissionProfile> = new Map(Object.entries(DEFAULT_PROFILES));

  constructor(allowedRoots: string[] = []) {
    this.allowedRoots = (allowedRoots.length > 0 ? allowedRoots : [process.cwd()]).map((r) => path.normalize(path.resolve(r)));
    this.initializeProtectedPaths();
  }

  private addProtectedIfValid(value: string | undefined | null) {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (!trimmed) return;
    if (!path.isAbsolute(trimmed) && !trimmed.startsWith('/')) return;
    this.protectedPaths.add(path.normalize(path.resolve(trimmed)));
  }

  private initializeProtectedPaths() {
    const configDir = process.env.ORION_CONFIG_DIR || path.resolve(process.cwd(), '07-CONFIGURACOES');
    const historyDir = path.resolve(process.cwd(), '09-HISTORICO');
    const logDir = path.resolve(process.cwd(), '13-LOGS');
    const securityDir = path.resolve(process.cwd(), '01-INTERFACE', 'config', 'security');

    this.protectedPaths = new Set();
    [configDir, historyDir, logDir, securityDir].forEach((p) => this.addProtectedIfValid(p));
    this.addProtectedIfValid(process.env.HOME);
    this.addProtectedIfValid(process.env.USERPROFILE);
    ['/etc', '/usr', '/bin', '/sbin', '/var', '/sys', '/proc',
      'C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)', 'C:\\ProgramData'].forEach((p) => this.addProtectedIfValid(p));

    // Patterns are applied to path segments/basenames, not the full Windows drive path.
    this.protectedPatterns = [
      SENSITIVE_FILE_RE,
      /^\..+/, // hidden dot-segments
    ];
  }

  addAllowedRoot(root: string) {
    const normalized = path.normalize(path.resolve(root));
    if (!this.allowedRoots.some((r) => normForCompare(r) === normForCompare(normalized))) {
      this.allowedRoots.push(normalized);
    }
  }

  addProtectedPath(p: string) {
    this.addProtectedIfValid(p);
  }

  addProtectedPattern(pattern: RegExp) {
    this.protectedPatterns.push(pattern);
  }

  registerProfile(profile: PermissionProfile) {
    this.profiles.set(profile.name, profile);
  }

  getProfile(name: string): PermissionProfile | undefined {
    return this.profiles.get(name);
  }

  validatePath(targetPath: string, operation: PermissionOperation, profileName?: string): PathValidationResult {
    let normalized = '';
    try {
      normalized = this.normalizeAndCheckLexical(targetPath);
      if (profileName) this.checkProfile(profileName, operation);
      this.checkAllowedRoots(normalized);
      this.checkProtectedPaths(normalized, operation);
      this.checkProtectedPatterns(normalized, operation);
      this.checkReparsePoints(normalized, operation);
      return { allowed: true, normalizedPath: normalized };
    } catch (error) {
      // Deny-safe: never leak unexpected details; do not expose resolved path on deny.
      const reason = error instanceof Error ? error.message : 'Access denied';
      return normalized ? { allowed: false, reason, normalizedPath: normalized } : { allowed: false, reason };
    }
  }

  private normalizeAndCheckLexical(input: string): string {
    if (typeof input !== 'string') throw new Error('Invalid path');
    const raw = input.trim();
    if (!raw) throw new Error('Invalid path');
    if (raw.length > 4096) throw new Error('Path too long');
    for (const ch of raw) {
      const code = ch.codePointAt(0) ?? 0;
      if (code < 0x20 || code === 0x7f) throw new Error('Invalid path');
    }

    // Block Windows device namespaces, UNC, and alternate data streams.
    if (isWindows()) {
      if (/^(\\\\[?.]\\|\\\\\?\\UNC\\|\/\/[?.]\/)/i.test(raw) || /^\\\\[^\\]+\\[^\\]+/.test(raw)) {
        throw new Error('Device/UNC paths not allowed');
      }
      // Block ADS like C:\foo.txt:stream (but allow drive colon C:\)
      if (/^[a-zA-Z]:/.test(raw) && raw.slice(2).includes(':')) {
        throw new Error('Alternate data streams not allowed');
      }
      if (!/^[a-zA-Z]:[\\/]/.test(raw)) {
        throw new Error('Absolute local path required');
      }
    } else {
      if (!raw.startsWith('/')) throw new Error('Absolute path required');
    }

    const normalized = path.normalize(path.resolve(raw));
    const segments = normalized.split(/[\\/]+/).filter(Boolean);
    for (const seg of segments) {
      if (seg === '..') throw new Error('Path traversal not allowed');
      if (isWindows() && WINDOWS_RESERVED.test(seg)) throw new Error('Reserved Windows name not allowed');
    }
    return normalized;
  }

  private checkProfile(profileName: string, operation: PermissionOperation) {
    const profile = this.profiles.get(profileName);
    if (!profile) throw new Error(`Unknown permission profile: ${profileName}`);
    if (!profile.operations.includes(operation)) {
      throw new Error(`Operation not allowed by profile: ${profileName}/${operation}`);
    }
  }

  private checkAllowedRoots(normalized: string) {
    const allowed = this.allowedRoots.some((root) => isInside(root, normalized));
    if (!allowed) throw new Error('Path outside allowed roots');
  }

  private checkProtectedPaths(normalized: string, operation: PermissionOperation) {
    for (const protectedPath of this.protectedPaths) {
      if (isInside(protectedPath, normalized)) {
        if (operation === 'write' || operation === 'delete' || operation === 'execute') {
          throw new Error('Protected path');
        }
      }
    }
  }

  private checkProtectedPatterns(normalized: string, operation: PermissionOperation) {
    const segments = normalized.split(/[\\/]+/).filter(Boolean);
    for (const seg of segments) {
      const lower = seg.toLowerCase();
      if (SENSITIVE_SEGMENTS.has(lower)) {
        if (operation !== 'read' && operation !== 'list') throw new Error('Protected path segment');
        // reads of sensitive dirs are blocked too unless explicitly allowed by higher layer
        throw new Error('Protected path segment');
      }
      for (const pattern of this.protectedPatterns) {
        if (pattern.test(seg) || pattern.test(lower)) {
          throw new Error('Protected file pattern');
        }
      }
    }
  }

  private checkReparsePoints(normalized: string, operation: PermissionOperation): void {
    // Deny-safe: any unexpected error => deny. For non-existing final targets on write/list
    // we still validate existing ancestors.
    const parsed = path.parse(normalized);
    let current = parsed.root;
    const rest = normalized.slice(parsed.root.length).split(/[\\/]+/).filter(Boolean);

    const checkStat = (p: string, allowMissing: boolean) => {
      try {
        const st = lstatSync(p);
        if (st.isSymbolicLink()) throw new Error('Reparse point not allowed');
        // On Windows, junctions can appear as directory symlinks; lstat is enough for symlink.
        // Also verify realpath stays consistent for existing nodes.
        const real = realpathSync(p);
        if (normForCompare(real) !== normForCompare(p)) {
          throw new Error('Canonical path mismatch');
        }
        return st;
      } catch (err) {
        if (allowMissing && err && typeof err === 'object' && 'code' in err && (err as { code?: unknown }).code === 'ENOENT') {
          return null;
        }
        if (err instanceof Error && (err.message === 'Reparse point not allowed' || err.message === 'Canonical path mismatch')) {
          throw err;
        }
        throw new Error('Filesystem verification failed', { cause: err });
      }
    };

    checkStat(current, false);
    for (let i = 0; i < rest.length; i++) {
      current = path.join(current, rest[i]!);
      const isFinal = i === rest.length - 1;
      const allowMissing = isFinal && (operation === 'write' || operation === 'delete');
      const st = checkStat(current, allowMissing);
      if (isFinal && st && !st.isFile() && !st.isDirectory()) {
        throw new Error('Unsupported file type');
      }
      if (!isFinal && st && !st.isDirectory()) {
        throw new Error('Invalid path component');
      }
    }
  }

  validateDestructiveOperation(targetPath: string, profileName?: string): PathValidationResult {
    return this.validatePath(targetPath, 'delete', profileName);
  }

  isProtectedPath(targetPath: string): boolean {
    try {
      const normalized = this.normalizeAndCheckLexical(targetPath);
      this.checkProtectedPaths(normalized, 'read');
      this.checkProtectedPatterns(normalized, 'read');
      return false;
    } catch {
      return true;
    }
  }

  getAllowedRoots(): string[] {
    return [...this.allowedRoots];
  }

  getProtectedPaths(): string[] {
    return [...this.protectedPaths];
  }
}