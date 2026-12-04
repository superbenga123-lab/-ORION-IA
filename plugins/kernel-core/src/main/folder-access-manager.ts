import type { AccessPolicy } from './access-policy.js';

export interface FolderAuthorization {
  conversationId: string;
  folderPath: string;
  permissions: FolderPermission[];
  authorizedAt: string;
  authorizedBy: string;
}

export type FolderPermission = 'read' | 'write' | 'delete' | 'execute' | 'list';

export interface AccessCheckResult {
  allowed: boolean;
  reason?: string;
  requiredPermissions?: FolderPermission[];
}

export class FolderAccessManager {
  private accessPolicy: AccessPolicy;
  private authorizations: Map<string, FolderAuthorization[]> = new Map();

  constructor(accessPolicy: AccessPolicy) {
    this.accessPolicy = accessPolicy;
  }

  authorizeFolder(
    conversationId: string,
    folderPath: string,
    permissions: FolderPermission[],
    authorizedBy: string = 'user'
  ): FolderAuthorization {
    const validation = this.accessPolicy.validatePath(folderPath, 'read');
    if (!validation.allowed) {
      throw new Error(`Cannot authorize folder: ${validation.reason}`);
    }

    const normalizedPath = validation.normalizedPath!;
    const existing = this.getAuthorization(conversationId, normalizedPath);
    if (existing) {
      existing.permissions = [...new Set([...existing.permissions, ...permissions])];
      return existing;
    }

    const authorization: FolderAuthorization = {
      conversationId,
      folderPath: normalizedPath,
      permissions: [...new Set(permissions)],
      authorizedAt: new Date().toISOString(),
      authorizedBy,
    };

    const convAuths = this.authorizations.get(conversationId) || [];
    convAuths.push(authorization);
    this.authorizations.set(conversationId, convAuths);

    return authorization;
  }

  revokeFolder(conversationId: string, folderPath: string): boolean {
    const validation = this.accessPolicy.validatePath(folderPath, 'read');
    if (!validation.allowed) {
      return false;
    }

    const normalizedPath = validation.normalizedPath!;
    const convAuths = this.authorizations.get(conversationId) || [];
    const index = convAuths.findIndex(a => a.folderPath === normalizedPath);
    if (index === -1) {
      return false;
    }

    convAuths.splice(index, 1);
    if (convAuths.length === 0) {
      this.authorizations.delete(conversationId);
    }
    return true;
  }

  getAuthorizedFolders(conversationId: string): FolderAuthorization[] {
    return this.authorizations.get(conversationId) || [];
  }

  checkAccess(conversationId: string, folderPath: string, operation: FolderPermission): AccessCheckResult {
    const validation = this.accessPolicy.validatePath(folderPath, operation);
    if (!validation.allowed) {
      return validation.reason === undefined
        ? { allowed: false }
        : { allowed: false, reason: validation.reason };
    }

    const normalizedPath = validation.normalizedPath!;
    const convAuths = this.authorizations.get(conversationId) || [];

    for (const auth of convAuths) {
      if (this.pathMatches(auth.folderPath, normalizedPath)) {
        if (auth.permissions.includes(operation) || auth.permissions.includes('execute')) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `Missing permission: ${operation}`,
          requiredPermissions: [operation],
        };
      }
    }

    return {
      allowed: false,
      reason: 'Folder not authorized for this conversation',
      requiredPermissions: [operation],
    };
  }

  private getAuthorization(conversationId: string, folderPath: string): FolderAuthorization | undefined {
    const convAuths = this.authorizations.get(conversationId) || [];
    return convAuths.find(a => a.folderPath === folderPath);
  }

  private pathMatches(authorizedPath: string, requestedPath: string): boolean {
    const normAuth = authorizedPath.replace(/[/\\]+$/, '');
    const normReq = requestedPath.replace(/[/\\]+$/, '');
    return normReq === normAuth || normReq.startsWith(normAuth + '/') || normReq.startsWith(normAuth + '\\');
  }

  getAllAuthorizations(): FolderAuthorization[] {
    const all: FolderAuthorization[] = [];
    for (const auths of this.authorizations.values()) {
      all.push(...auths);
    }
    return all;
  }

  clearConversation(conversationId: string): void {
    this.authorizations.delete(conversationId);
  }

  clearAll(): void {
    this.authorizations.clear();
  }
}