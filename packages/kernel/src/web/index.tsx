import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';

export interface PluginSDK {
  extensions: unknown;
  domainObjects: unknown;
  objectTypes: unknown;
  commands: unknown;
  contextKeys: unknown;
  flags: unknown;
  logger: {
    info: (msg: string) => void;
    warn: (msg: string) => void;
    error: (msg: string) => void;
  };
  onDispose: (callback: () => void) => void;
}

const KernelContext = createContext<{ kernel: unknown; sdk: PluginSDK } | null>(null);

export function useSDK(): PluginSDK {
  const ctx = useContext(KernelContext);
  if (!ctx) {
    throw new Error('useSDK must be used within a KernelProvider');
  }
  return ctx.sdk;
}

export function useExtensions<T>(extensionPoint: string): T[] {
  const { kernel } = useContext(KernelContext) ?? { kernel: null };
  if (!kernel) return [] as T[];
  const implementations = kernel.extensions.getImplementations(extensionPoint);
  return Array.from(implementations.values()) as T[];
}

export function useExclusive<T>(extensionPoint: string): T | undefined {
  const { kernel } = useContext(KernelContext) ?? { kernel: null };
  if (!kernel) return undefined;
  return kernel.extensions.getExclusiveImplementation(extensionPoint) as T | undefined;
}

export function useDomainObject<T>(name: string): T | null {
  const { kernel } = useContext(KernelContext) ?? { kernel: null };
  if (!kernel) return null;
  const dobj = kernel.domainObjects.getDomainObject(name);
  return (dobj?.instance as T) ?? null;
}

export function useDomainObjectState<T>(name: string, selector: (instance: T) => unknown): unknown {
  const instance = useDomainObject<T>(name);
  if (!instance) return undefined;
  return selector(instance);
}

export function useContextKey(name: string): boolean {
  const { kernel } = useContext(KernelContext) ?? { kernel: null };
  if (!kernel) return false;
  const [_forceUpdate] = useSyncExternalStore(
    kernel.contextKeys.subscribe?.bind(kernel.contextKeys) ?? (() => () => {}),
    () => kernel.contextKeys.evaluate(name),
    () => false
  );
  return kernel.contextKeys.evaluate(name);
}

export function useContextKeyWithSubscribe(name: string): boolean {
  const { kernel } = useContext(KernelContext) ?? { kernel: null };
  if (!kernel) return false;
  const evaluate = () => kernel.contextKeys.evaluate(name);
  return useSyncExternalStore(
    kernel.contextKeys.subscribe?.bind(kernel.contextKeys) ?? (() => () => {}),
    evaluate,
    evaluate
  );
}

export interface RenderContributionProps<T> {
  extensionPoint: string;
  children: (contributions: T[]) => React.ReactNode;
  fallback?: React.ReactNode;
}

export function RenderContribution<T>({ extensionPoint, children, fallback }: RenderContributionProps<T>) {
  const contributions = useExtensions<T>(extensionPoint);
  if (contributions.length === 0) return <>{fallback}</>;
  return <>{children(contributions)}</>;
}

export function dragSourceProps(type: string, id: string) {
  return {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData('application/x.orion.object', JSON.stringify({ type, id }));
    },
  };
}

export function useDropTarget(types: string[], onDrop: (refs: { type: string; id: string }[]) => void) {
  const [_forceUpdate] = useSyncExternalStore(() => () => {}, () => 0, () => 0);
  
  useEffect(() => {
    const handleDragOver = (e: DragEvent) => e.preventDefault();
    const handleDrop = (e: DragEvent) => {
      e.preventDefault();
      const data = e.dataTransfer.getData('application/x.orion.object');
      if (data) {
        try {
          const ref = JSON.parse(data);
          if (types.includes(ref.type)) {
            onDrop([ref]);
          }
        } catch {
          // ignore parse errors
        }
      };
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, [types, onDrop]);

  return {};
}

export function createKernelContext(kernel: unknown, sdk: PluginSDK) {
  return { kernel, sdk };
}

export { KernelContext };