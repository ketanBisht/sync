import { z } from 'zod';
import { IncidentSchema, IncidentStatusSchema } from './incident.schema';
import { HelpRequestSchema } from './help-request.schema';
import { ResourceSchema } from './resource.schema';

export const IncidentUpsertPayloadSchema = z.object({
  type: z.literal('INCIDENT_UPSERT'),
  incident: IncidentSchema,
});

export const IncidentStatusUpdatePayloadSchema = z.object({
  type: z.literal('INCIDENT_STATUS_UPDATE'),
  incidentId: z.string().uuid(),
  status: IncidentStatusSchema,
  updatedAt: z.string().datetime(),
  updatedBy: z.string().uuid(),
});

export const HelpRequestUpsertPayloadSchema = z.object({
  type: z.literal('HELP_REQUEST_UPSERT'),
  helpRequest: HelpRequestSchema,
});

export const ResourceUpsertPayloadSchema = z.object({
  type: z.literal('RESOURCE_UPSERT'),
  resource: ResourceSchema,
});

export const EmergencyReportPayloadSchema = z.object({
  type: z.enum(['EMERGENCY_REPORT', 'SOS']),
  description: z.string().min(1),
  category: z.string().optional(),
  severity: z.string().optional(),
});

export const ChatMessagePayloadSchema = z.object({
  type: z.literal('CHAT_MESSAGE'),
  chatId: z.string().uuid(),
  senderName: z.string().min(1).max(60),
  text: z.string().min(1).max(2000),
  createdAt: z.string().datetime(),
});

export const SyncPayloadSchema = z.discriminatedUnion('type', [
  IncidentUpsertPayloadSchema,
  IncidentStatusUpdatePayloadSchema,
  HelpRequestUpsertPayloadSchema,
  ResourceUpsertPayloadSchema,
  ChatMessagePayloadSchema,
  z.object({
    type: z.literal('EMERGENCY_REPORT'),
    description: z.string().min(1),
    category: z.string().optional(),
    severity: z.string().optional(),
  }),
  z.object({
    type: z.literal('SOS'),
    description: z.string().min(1),
    category: z.string().optional(),
    severity: z.string().optional(),
  }),
]);

export type SyncPayload = z.infer<typeof SyncPayloadSchema>;
