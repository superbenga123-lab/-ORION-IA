import { z } from 'zod';
import type { ZodSchema } from 'zod';

export interface PluginManifest {
  name: string;
  version: string;
  description?: string;
  main?: string;
  web?: string;
  permissions?: string[];
  extensionPoints?: ExtensionPointManifest[];
  usesExtensionPoints?: string[];
  domainObjects?: DomainObjectManifest[];
  objectTypes?: ObjectTypeManifest[];
  commands?: CommandManifest[];
  contextKeys?: ContextKeyManifest[];
  flags?: FlagManifest[];
  telemetryEvents?: TelemetryEventManifest[];
}

export interface ExtensionPointManifest {
  name: string;
  type: 'additive' | 'exclusive' | 'decision';
  schema?: ZodSchema;
  description?: string;
}

export interface DomainObjectManifest {
  name: string;
  description?: string;
  methods?: MethodManifest[];
  events?: EventManifest[];
}

export interface MethodManifest {
  name: string;
  params?: ZodSchema;
  returns?: ZodSchema;
  description?: string;
}

export interface EventManifest {
  name: string;
  payload?: ZodSchema;
  description?: string;
}

export interface ObjectTypeManifest {
  name: string;
  description?: string;
  schema?: ZodSchema;
}

export interface CommandManifest {
  name: string;
  description?: string;
  schema?: ZodSchema;
}

export interface ContextKeyManifest {
  name: string;
  description?: string;
}

export interface FlagManifest {
  name: string;
  description?: string;
  default?: boolean;
}

export interface TelemetryEventManifest {
  name: string;
  description?: string;
  schema?: ZodSchema;
}

export const PluginManifestSchema = z.object({
  name: z.string(),
  version: z.string(),
  description: z.string().optional(),
  main: z.string().optional(),
  web: z.string().optional(),
  permissions: z.array(z.string()).optional(),
  extensionPoints: z.array(z.object({
    name: z.string(),
    type: z.enum(['additive', 'exclusive', 'decision']),
    schema: z.unknown().optional(),
    description: z.string().optional(),
  })).optional(),
  usesExtensionPoints: z.array(z.string()).optional(),
  domainObjects: z.array(z.object({
    name: z.string(),
    description: z.string().optional(),
    methods: z.array(z.object({
      name: z.string(),
      params: z.unknown().optional(),
      returns: z.unknown().optional(),
      description: z.string().optional(),
    })).optional(),
    events: z.array(z.object({
      name: z.string(),
      payload: z.unknown().optional(),
      description: z.string().optional(),
    })).optional(),
  })).optional(),
  objectTypes: z.array(z.object({
    name: z.string(),
    description: z.string().optional(),
    schema: z.unknown().optional(),
  })).optional(),
  commands: z.array(z.object({
    name: z.string(),
    description: z.string().optional(),
    schema: z.unknown().optional(),
  })).optional(),
  contextKeys: z.array(z.object({
    name: z.string(),
    description: z.string().optional(),
  })).optional(),
  flags: z.array(z.object({
    name: z.string(),
    description: z.string().optional(),
    default: z.boolean().optional(),
  })).optional(),
  telemetryEvents: z.array(z.object({
    name: z.string(),
    description: z.string().optional(),
    schema: z.unknown().optional(),
  })).optional(),
});

export function definePlugin(manifest: PluginManifest): PluginManifest {
  return manifest;
}