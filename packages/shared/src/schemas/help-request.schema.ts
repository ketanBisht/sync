import { z } from 'zod';
import { IncidentSeveritySchema } from './incident.schema';

export type HelpRequestStatus = 'open' | 'fulfilled' | 'cancelled';

export interface HelpRequest {
  helpRequestId: string;
  incidentId: string;
  requesterId: string;
  helpType: string;
  urgency: 'low' | 'medium' | 'high' | 'critical';
  description: string;
  status: HelpRequestStatus;
  createdAt: string;
  updatedAt: string;
}

export const HelpRequestStatusSchema = z.enum(['open', 'fulfilled', 'cancelled']);

export const HelpRequestSchema = z.object({
  helpRequestId: z.string().uuid(),
  incidentId: z.string().uuid(),
  requesterId: z.string().uuid(),
  helpType: z.string().min(1).max(100),
  urgency: IncidentSeveritySchema,
  description: z.string().min(1).max(1000),
  status: HelpRequestStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}) satisfies z.ZodType<HelpRequest>;

export type HelpRequestInput = z.infer<typeof HelpRequestSchema>;
