import { resolve, normalize, sep } from 'path';
import { lstatSync } from 'fs';

export interface PathValidationResult {
  allowed: boolean;
  reason?: string;
  normalizedPath?: string;
}

export class AccessPolicy {
  private protectedPaths: Set<string> = new Set();
  private protectedPatterns: RegExp[] = [];
  private allowedRoots: string[] = [];

  constructor(allowedRoots: string[] = []) {
    this.allowedRoots = allowedRoots.length > 0 ? allowedRoots : [process.cwd()];
    this.initializeProtectedPaths();
  }

  private initializeProtectedPaths() {
    const configDir = process.env.ORION_CONFIG_DIR || resolve(process.cwd(), '07-CONFIGURACOES');
    const historyDir = resolve(process.cwd(), '09-HISTORICO');
    const logDir = resolve(process.cwd(), '13-LOGS');
    const securityDir = resolve(process.cwd(), '01-INTERFACE', 'config', 'security');

    this.protectedPaths = new Set([
      normalize(configDir),
      normalize(historyDir),
      normalize(logDir),
      normalize(securityDir),
      normalize(process.env.HOME || ''),
      normalize(process.env.USERPROFILE || ''),
      '/etc',
      '/usr',
      '/bin',
      '/sbin',
      '/var',
      '/sys',
      '/proc',
      'C:\\Windows',
      'C:\\Program Files',
      'C:\\Program Files (x86)',
      'C:\\Users\\All Users',
      'C:\\ProgramData',
    ]);

    this.protectedPatterns = [
      /^\..*/, // hidden files
      /.*\.env.*/, // env files
      /.*\.key$/, // key files
      /.*\.pem$/, // pem files
      /.*\.p12$/, // p12 files
      /.*\.pfx$/, // pfx files
      /id_rsa/, // ssh keys
      /id_ed25519/,
      /\.ssh/,
      /\.aws/,
      /\.gcp/,
      /\.docker/,
      /\.kube/,
    ];
  }

  addAllowedRoot(root: string) {
    const normalized = normalize(resolve(root));
    if (!this.allowedRoots.includes(normalized)) {
      this.allowedRoots.push(normalized);
    }
  }

  addProtectedPath(path: string) {
    this.protectedPaths.add(normalize(resolve(path)));
  }

  addProtectedPattern(pattern: RegExp) {
    this.protectedPatterns.push(pattern);
  }

  validatePath(path: string, operation: 'read' | 'write' | 'delete' | 'execute'): PathValidationResult {
    try {
      const normalized = normalize(resolve(path));
      this.checkPathSafety(normalized);
      this.checkAllowedRoots(normalized);
      this.checkProtectedPaths(normalized, operation);
      this.checkProtectedPatterns(normalized);
      this.checkReparsePoints(normalized);

      return {
        allowed: true,
        normalizedPath: normalized,
      };
    } catch (error) {
      return {
        allowed: false,
        reason: error instanceof Error ? error.message : 'Unknown validation error',
        normalizedPath: normalize(resolve(path)),
      };
    }
  }

  private checkPathSafety(normalized: string) {
    if (normalized.includes('..')) {
      throw new Error('Path traversal not allowed');
    }
    if (normalized.length > 4096) {
      throw new Error('Path too long');
    }
  }

  private checkAllowedRoots(normalized: string) {
    const isAllowed = this.allowedRoots.some(root => normalized.startsWith(normalize(root) + sep) || normalized === normalize(root));
    if (!isAllowed) {
      throw new Error(`Path outside allowed roots: ${normalized}`);
    }
  }

  private checkProtectedPaths(normalized: string, operation: string) {
    for (const protectedPath of this.protectedPaths) {
      const normProtected = normalize(protectedPath);
      if (normalized.startsWith(normProtected + sep) || normalized === normProtected) {
        if (operation === 'write' || operation === 'delete') {
          throw new Error(`Protected path: ${normalized}`);
        }
      }
    }
  }

  private checkProtectedPatterns(normalized: string) {
    for (const pattern of this.protectedPatterns) {
      if (pattern.test(normalized)) {
        throw new Error(`Protected file pattern: ${normalized}`);
      }
    }
  }

  private checkReparsePoints(normalized: string) {
    try {
      const stats = lstatSync(normalized);
      if (stats.isSymbolicLink() || (stats as unknown).isJunction?.()) {
        throw new Error('Reparse points (symlinks, junctions) not allowed');
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('Reparse points')) {
        throw error;
      }
    }
  }

  validateDestructiveOperation(path: string): PathValidationResult {
    return this.validatePath(path, 'delete');
  }

  isProtectedPath(path: string): boolean {
    const normalized = normalize(resolve(path));
    for (const protectedPath of this.protectedPaths) {
      const normProtected = normalize(protectedPath);
      if (normalized.startsWith(normProtected + sep) || normalized === normProtected) {
        return true;
      }
    }
    for (const pattern of this.protectedPatterns) {
      if (pattern.test(normalized)) {
        return true;
      }
    }
    return false;
  }

  getAllowedRoots(): string[] {
    return [...this.allowedRoots];
  }

  getProtectedPaths(): string[] {
    return [...this.protectedPaths];
  }
}