export {
  definePlugin,
  defineExtensionPoint,
  defineDecisionExtensionPoint,
  implementation,
  defineDomainObject,
  method,
  defineObjectType,
  ref,
  KernelError,
  mainHost,
} from './kernel.js';

export {
  KernelCommand,
  KernelService,
  KernelQuit,
  KernelWindowView,
  KernelFlag,
  KernelTelemetryEvent,
  KernelTelemetrySink,
  KernelFlagSource,
  KernelIdentityProvider,
  KernelLinkedAccount,
} from './kernel-extension-points.js';

export {
  KernelApp,
  KernelWindows,
  KernelIdentity,
  KernelFlags,
  KernelTelemetry,
  KernelStorage,
  KernelKVStorage,
  KernelFileStorage,
  KernelNotifications,
  KernelProtocols,
  KernelEmbeddedHosts,
  KernelOSOpen,
  KernelUpdater,
} from './kernel-domain-objects.js';

export type {
  PluginManifest,
  ExtensionPointManifest,
  DomainObjectManifest,
  ObjectTypeManifest,
  CommandManifest,
  ContextKeyManifest,
  FlagManifest,
  TelemetryEventManifest,
} from './manifest.js';

export type { PluginSDK } from './kernel.js';