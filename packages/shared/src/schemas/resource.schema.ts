import { z } from 'zod';

export type ResourceKind = 'offer' | 'request';

export interface Resource {
  resourceId: string;
  providerId: string;
  kind: ResourceKind;
  resourceType: string;
  quantity: number;
  location: string;
  available: boolean;
  createdAt: string;
  updatedAt: string;
}

export const ResourceKindSchema = z.enum(['offer', 'request']);

export const ResourceSchema = z.object({
  resourceId: z.string().uuid(),
  providerId: z.string().uuid(),
  kind: ResourceKindSchema,
  resourceType: z.string().min(1).max(100),
  quantity: z.number().int().min(1).max(1_000_000),
  location: z.string().min(1).max(200),
  available: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}) satisfies z.ZodType<Resource>;

export type ResourceInput = z.infer<typeof ResourceSchema>;
