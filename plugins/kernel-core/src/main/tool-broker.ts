import type { AccessPolicy } from './access-policy.js';
import type { FolderAccessManager } from './folder-access-manager.js';

export interface ToolResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface FileReadResult {
  content: string;
  encoding: string;
  path: string;
}

export interface FileWriteResult {
  success: boolean;
  path: string;
  size: number;
}

export interface DirectoryEntry {
  name: string;
  path: string;
  type: 'file' | 'directory' | 'symlink';
  size?: number;
  modified?: string;
}

export interface DirectoryListResult {
  entries: DirectoryEntry[];
}

export interface DeleteResult {
  success: boolean;
  path: string;
  deletedCount?: number;
}

export class ToolBroker {
  private accessPolicy: AccessPolicy;
  private folderAccessManager: FolderAccessManager;
  private enabled: boolean = true;

  constructor(accessPolicy: AccessPolicy, folderAccessManager: FolderAccessManager) {
    this.accessPolicy = accessPolicy;
    this.folderAccessManager = folderAccessManager;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  async readFile(path: string, encoding: string = 'utf-8'): Promise<FileReadResult> {
    if (!this.enabled) {
      throw new Error('Tool broker is disabled');
    }

    const validation = this.accessPolicy.validatePath(path, 'read');
    if (!validation.allowed) {
      throw new Error(`Access denied: ${validation.reason}`);
    }

    const fs = await import('fs/promises');
    const content = await fs.readFile(path, encoding as BufferEncoding);
    return { content, encoding, path };
  }

  async writeFile(path: string, content: string, encoding: string = 'utf-8'): Promise<FileWriteResult> {
    if (!this.enabled) {
      throw new Error('Tool broker is disabled');
    }

    const validation = this.accessPolicy.validatePath(path, 'write');
    if (!validation.allowed) {
      throw new Error(`Access denied: ${validation.reason}`);
    }

    if (this.accessPolicy.isProtectedPath(path)) {
      throw new Error(`Protected path: ${path}`);
    }

    const fs = await import('fs/promises');
    await fs.writeFile(path, content, encoding as BufferEncoding);
    const stats = await fs.stat(path);
    return { success: true, path, size: stats.size };
  }

  async listDirectory(path: string, recursive: boolean = false): Promise<DirectoryListResult> {
    if (!this.enabled) {
      throw new Error('Tool broker is disabled');
    }

    const validation = this.accessPolicy.validatePath(path, 'read');
    if (!validation.allowed) {
      throw new Error(`Access denied: ${validation.reason}`);
    }

    const fs = await import('fs/promises');
    const entries: DirectoryEntry[] = [];

    async function scanDir(dirPath: string, basePath: string) {
      const dirEntries = await fs.readdir(dirPath, { withFileTypes: true });
      for (const entry of dirEntries) {
        const fullPath = `${dirPath}/${entry.name}`;
        const relPath = `${basePath}/${entry.name}`;
        let type: DirectoryEntry['type'] = 'file';
        if (entry.isDirectory()) type = 'directory';
        else if (entry.isSymbolicLink()) type = 'symlink';

        let size: number | undefined;
        let modified: string | undefined;
        try {
          const stats = await fs.stat(fullPath);
          size = stats.size;
          modified = stats.mtime.toISOString();
        } catch {
          // ignore stat errors, leave size/modified as undefined
        }

        const dirEntry: DirectoryEntry = {
          name: entry.name,
          path: relPath,
          type,
          ...(size !== undefined ? { size } : {}),
          ...(modified !== undefined ? { modified } : {}),
        };
        entries.push(dirEntry);

        if (recursive && entry.isDirectory() && !entry.isSymbolicLink()) {
          await scanDir(fullPath, relPath);
        }
      }
    }

    await scanDir(path, path);
    return { entries };
  }

  async deleteFile(path: string, recursive: boolean = false): Promise<DeleteResult> {
    if (!this.enabled) {
      throw new Error('Tool broker is disabled');
    }

    const validation = this.accessPolicy.validatePath(path, 'delete');
    if (!validation.allowed) {
      throw new Error(`Access denied: ${validation.reason}`);
    }

    if (this.accessPolicy.isProtectedPath(path)) {
      throw new Error(`Protected path: ${path}`);
    }

    const fs = await import('fs/promises');
    let deletedCount = 0;

    if (recursive) {
      await fs.rm(path, { recursive: true, force: true });
      deletedCount = 1;
    } else {
      try {
        await fs.unlink(path);
        deletedCount = 1;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EISDIR') {
          throw new Error('Path is a directory. Use recursive: true to delete directories.', { cause: error });
        }
        throw error;
      }
    }

    return { success: true, path, deletedCount };
  }

  getAccessPolicy(): AccessPolicy {
    return this.accessPolicy;
  }

  getFolderAccessManager(): FolderAccessManager {
    return this.folderAccessManager;
  }
}