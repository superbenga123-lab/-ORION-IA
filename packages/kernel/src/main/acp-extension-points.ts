import { z } from 'zod';
import type { ZodSchema } from 'zod';

export const ACPExtensionPoints = {
  agent: {
    name: 'acp/agent',
    type: 'additive' as const,
    schema: z.any() as ZodSchema,
    description: 'ACP Agent implementations',
  },

  tool: {
    name: 'acp/tool',
    type: 'additive' as const,
    schema: z.any() as ZodSchema,
    description: 'ACP Tool implementations (MCP stdio + native)',
  },

  modelProvider: {
    name: 'acp/modelProvider',
    type: 'exclusive' as const,
    schema: z.any() as ZodSchema,
    description: 'Model provider implementations (local, cloud, hybrid)',
  },

  paneKind: {
    name: 'acp/paneKind',
    type: 'additive' as const,
    schema: z.any() as ZodSchema,
    description: 'Pane kinds for work sessions',
  },

  opener: {
    name: 'acp/opener',
    type: 'additive' as const,
    schema: z.any() as ZodSchema,
    description: 'URI scheme openers',
  },

  contextKey: {
    name: 'acp/contextKey',
    type: 'additive' as const,
    schema: z.any() as ZodSchema,
    description: 'Context keys for when clauses',
  },

  flag: {
    name: 'acp/flag',
    type: 'additive' as const,
    schema: z.any() as ZodSchema,
    description: 'Feature flags',
  },

  command: {
    name: 'acp/command',
    type: 'additive' as const,
    schema: z.any() as ZodSchema,
    description: 'Commands',
  },

  toolRenderer: {
    name: 'acp/toolRenderer',
    type: 'additive' as const,
    schema: z.any() as ZodSchema,
    description: 'Tool call/result renderers',
  },

  flagSource: {
    name: 'acp/flagSource',
    type: 'exclusive' as const,
    schema: z.any() as ZodSchema,
    description: 'Flag source (LaunchDarkly, local, etc.)',
  },

  identityProvider: {
    name: 'acp/identityProvider',
    type: 'exclusive' as const,
    schema: z.any() as ZodSchema,
    description: 'Identity provider (Anaconda, GitHub, etc.)',
  },

  telemetrySink: {
    name: 'acp/telemetrySink',
    type: 'additive' as const,
    schema: z.any() as ZodSchema,
    description: 'Telemetry sink (Sentry, PostHog, etc.)',
  },

  telemetryEvent: {
    name: 'acp/telemetryEvent',
    type: 'additive' as const,
    schema: z.any() as ZodSchema,
    description: 'Telemetry event definitions',
  },

  linkedAccount: {
    name: 'acp/linkedAccount',
    type: 'additive' as const,
    schema: z.any() as ZodSchema,
    description: 'Linked external accounts',
  },
} as const;

export type ACPExtensionPointName = keyof typeof ACPExtensionPoints;

export function getACPExtensionPoint(name: ACPExtensionPointName) {
  return ACPExtensionPoints[name];
}

export function getAllACPExtensionPoints() {
  return Object.entries(ACPExtensionPoints).map(([name, def]) => ({
    name,
    type: def.type,
    schema: def.schema,
    description: def.description,
  }));
}