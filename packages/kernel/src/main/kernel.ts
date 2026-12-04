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

export class KernelError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'KernelError';
  }
}

class ExtensionRegistry {
  private extensionPoints = new Map<string, { type: string; schema: ZodSchema | undefined; implementations: Map<string, unknown> }>();

  defineExtensionPoint(name: string, type: 'additive' | 'exclusive' | 'decision', schema?: ZodSchema) {
    if (this.extensionPoints.has(name)) {
      throw new KernelError('DUPLICATE_EXTENSION_POINT', `Extension point ${name} already defined`);
    }
    this.extensionPoints.set(name, { type, schema: schema ?? undefined, implementations: new Map() });
  }

  getExtensionPoint(name: string) {
    return this.extensionPoints.get(name);
  }

  contribute(extensionPoint: string, contributor: string, implementation: unknown) {
    const ep = this.extensionPoints.get(extensionPoint);
    if (!ep) {
      throw new KernelError('UNKNOWN_EXTENSION_POINT', `Extension point ${extensionPoint} not found`);
    }
    if (ep.type === 'exclusive' && ep.implementations.size > 0) {
      throw new KernelError('EXCLUSIVE_EXTENSION_POINT', `Extension point ${extensionPoint} is exclusive`);
    }
    if (ep.schema) {
      const result = ep.schema.safeParse(implementation);
      if (!result.success) {
        throw new KernelError('INVALID_IMPLEMENTATION', `Implementation for ${extensionPoint} from ${contributor} failed validation: ${result.error.message}`);
      }
    }
    ep.implementations.set(contributor, implementation);
  }

  getImplementations(extensionPoint: string): Map<string, unknown> {
    const ep = this.extensionPoints.get(extensionPoint);
    return ep?.implementations ?? new Map();
  }

  getExclusiveImplementation(extensionPoint: string): unknown {
    const ep = this.extensionPoints.get(extensionPoint);
    if (!ep || ep.type !== 'exclusive') return undefined;
    const implementations = Array.from(ep.implementations.values());
    return implementations[0];
  }

  decide(extensionPoint: string): unknown {
    const ep = this.extensionPoints.get(extensionPoint);
    if (!ep || ep.type !== 'decision') return undefined;
    const implementations = Array.from(ep.implementations.values());
    for (const impl of implementations) {
      if (typeof impl === 'function' && impl()) return impl;
      if (impl === true) return impl;
    }
    return undefined;
  }
}

class DomainObjectRegistry {
  private objects = new Map<string, { manifest: DomainObjectManifest; instance: unknown }>();

  defineDomainObject(name: string, manifest: DomainObjectManifest, instance: unknown) {
    if (this.objects.has(name)) {
      throw new KernelError('DUPLICATE_DOMAIN_OBJECT', `Domain object ${name} already defined`);
    }
    this.objects.set(name, { manifest, instance });
  }

  getDomainObject(name: string) {
    return this.objects.get(name);
  }

  getAllDomainObjects() {
    return new Map(this.objects);
  }
}

class ObjectTypeRegistry {
  private types = new Map<string, { manifest: ObjectTypeManifest; resolve: (ref: { type: string; id: string }) => unknown }>();

  defineObjectType(name: string, manifest: ObjectTypeManifest, resolve: (ref: { type: string; id: string }) => unknown) {
    if (this.types.has(name)) {
      throw new KernelError('DUPLICATE_OBJECT_TYPE', `Object type ${name} already defined`);
    }
    this.types.set(name, { manifest, resolve });
  }

  getObjectType(name: string) {
    return this.types.get(name);
  }

  resolveRef(ref: { type: string; id: string }): unknown {
    const type = this.types.get(ref.type);
    if (!type) {
      throw new KernelError('UNKNOWN_OBJECT_TYPE', `Object type ${ref.type} not found`);
    }
    return type.resolve(ref);
  }
}

class CommandRegistry {
  private commands = new Map<string, { manifest: CommandManifest; handler: (args: unknown) => Promise<unknown> }>();

  defineCommand(name: string, manifest: CommandManifest, handler: (args: unknown) => Promise<unknown>) {
    if (this.commands.has(name)) {
      throw new KernelError('DUPLICATE_COMMAND', `Command ${name} already defined`);
    }
    this.commands.set(name, { manifest, handler });
  }

  getCommand(name: string) {
    return this.commands.get(name);
  }

  async executeCommand(name: string, args: unknown): Promise<unknown> {
    const cmd = this.commands.get(name);
    if (!cmd) {
      throw new KernelError('UNKNOWN_COMMAND', `Command ${name} not found`);
    }
    if (cmd.manifest.schema) {
      const result = cmd.manifest.schema.safeParse(args);
      if (!result.success) {
        throw new KernelError('INVALID_COMMAND_ARGS', `Invalid args for ${name}: ${result.error.message}`);
      }
    }
    return cmd.handler(args);
  }
}

class ContextKeyRegistry {
  private keys = new Map<string, () => boolean>();

  defineContextKey(name: string, evaluator: () => boolean) {
    if (this.keys.has(name)) {
      throw new KernelError('DUPLICATE_CONTEXT_KEY', `Context key ${name} already defined`);
    }
    this.keys.set(name, evaluator);
  }

  evaluate(name: string): boolean {
    const evaluator = this.keys.get(name);
    return evaluator ? evaluator() : false;
  }
}

class FlagRegistry {
  private flags = new Map<string, boolean>();

  defineFlag(name: string, defaultValue: boolean = false) {
    if (this.flags.has(name)) {
      throw new KernelError('DUPLICATE_FLAG', `Flag ${name} already defined`);
    }
    this.flags.set(name, defaultValue);
  }

  getFlag(name: string): boolean {
    return this.flags.get(name) ?? false;
  }

  setFlag(name: string, value: boolean) {
    if (!this.flags.has(name)) {
      throw new KernelError('UNKNOWN_FLAG', `Flag ${name} not defined`);
    }
    this.flags.set(name, value);
  }
}

export class Kernel {
  readonly extensions = new ExtensionRegistry();
  readonly domainObjects = new DomainObjectRegistry();
  readonly objectTypes = new ObjectTypeRegistry();
  readonly commands = new CommandRegistry();
  readonly contextKeys = new ContextKeyRegistry();
  readonly flags = new FlagRegistry();

  definePlugin(manifest: PluginManifest): void {
    if (manifest.extensionPoints) {
      for (const ep of manifest.extensionPoints) {
        this.extensions.defineExtensionPoint(ep.name, ep.type, ep.schema);
      }
    }
    if (manifest.domainObjects) {
      for (const _dobj of manifest.domainObjects) {
        // Domain objects are registered by the plugin during activation
      }
    }
    if (manifest.objectTypes) {
      for (const _ot of manifest.objectTypes) {
        // Object types are registered by the plugin during activation
      }
    }
    if (manifest.commands) {
      for (const _cmd of manifest.commands) {
        // Commands are registered by the plugin during activation
      }
    }
    if (manifest.contextKeys) {
      for (const ck of manifest.contextKeys) {
        this.contextKeys.defineContextKey(ck.name, () => true);
      }
    }
    if (manifest.flags) {
      for (const flag of manifest.flags) {
        this.flags.defineFlag(flag.name, flag.default ?? false);
      }
    }
  }

  activatePlugin(pluginName: string, activation: (sdk: PluginSDK) => void | Promise<void>): void {
    const sdk: PluginSDK = {
      extensions: this.extensions,
      domainObjects: this.domainObjects,
      objectTypes: this.objectTypes,
      commands: this.commands,
      contextKeys: this.contextKeys,
      flags: this.flags,
      logger: {
        info: (msg: string) => console.log(`[${pluginName}] ${msg}`),
        warn: (msg: string) => console.warn(`[${pluginName}] ${msg}`),
        error: (msg: string) => console.error(`[${pluginName}] ${msg}`),
      },
      onDispose: () => {},
    };
    activation(sdk);
  }
}

export interface PluginSDK {
  extensions: ExtensionRegistry;
  domainObjects: DomainObjectRegistry;
  objectTypes: ObjectTypeRegistry;
  commands: CommandRegistry;
  contextKeys: ContextKeyRegistry;
  flags: FlagRegistry;
  logger: {
    info: (msg: string) => void;
    warn: (msg: string) => void;
    error: (msg: string) => void;
  };
  onDispose: (callback: () => void) => void;
}

export function definePlugin(manifest: PluginManifest): PluginManifest {
  return manifest;
}

export function defineExtensionPoint(name: string, type: 'additive' | 'exclusive' | 'decision', schema?: ZodSchema) {
  return { name, type, schema };
}

export function defineDecisionExtensionPoint(name: string, schema?: ZodSchema) {
  return defineExtensionPoint(name, 'decision', schema);
}

export function implementation<T>(extensionPoint: string, contributor: string, impl: T): T {
  return impl;
}

export function defineDomainObject(name: string, manifest: DomainObjectManifest) {
  return { name, manifest };
}

export function method<T extends (...args: unknown[]) => unknown>(name: string, handler: T): T {
  return handler;
}

export function defineObjectType(name: string, manifest: ObjectTypeManifest) {
  return { name, manifest };
}

export function ref<T>(type: string, id: string): { type: string; id: string } & T {
  return { type, id } as { type: string; id: string } & T;
}

export const mainHost = {
  name: 'main',
};

export const KernelCommand = 'kernel/command';
export const KernelService = 'kernel/service';
export const KernelQuit = 'kernel/quit';
export const KernelWindowView = 'kernel/windowView';
export const KernelFlag = 'kernel/flag';
export const KernelTelemetryEvent = 'kernel/telemetryEvent';
export const KernelTelemetrySink = 'kernel/telemetrySink';
export const KernelFlagSource = 'kernel/flagSource';
export const KernelIdentityProvider = 'kernel/identityProvider';
export const KernelLinkedAccount = 'kernel/linkedAccount';

export const KernelApp = 'kernel/app';
export const KernelWindows = 'kernel/windows';
export const KernelIdentity = 'kernel/identity';
export const KernelFlags = 'kernel/flags';
export const KernelTelemetry = 'kernel/telemetry';
export const KernelStorage = 'kernel/storage';
export const KernelKVStorage = 'kernel/kvStorage';
export const KernelFileStorage = 'kernel/fileStorage';
export const KernelNotifications = 'kernel/notifications';
export const KernelProtocols = 'kernel/protocols';
export const KernelEmbeddedHosts = 'kernel/embeddedHosts';
export const KernelOSOpen = 'kernel/osOpen';
export const KernelUpdater = 'kernel/updater';