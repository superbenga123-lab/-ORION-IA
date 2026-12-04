import { z } from 'zod';
import type { ZodSchema } from 'zod';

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

export const KernelCommandSchema = z.any() as ZodSchema;
export const KernelServiceSchema = z.any() as ZodSchema;
export const KernelQuitSchema = z.any() as ZodSchema;
export const KernelWindowViewSchema = z.any() as ZodSchema;
export const KernelFlagSchema = z.any() as ZodSchema;
export const KernelTelemetryEventSchema = z.any() as ZodSchema;
export const KernelTelemetrySinkSchema = z.any() as ZodSchema;
export const KernelFlagSourceSchema = z.any() as ZodSchema;
export const KernelIdentityProviderSchema = z.any() as ZodSchema;
export const KernelLinkedAccountSchema = z.any() as ZodSchema;