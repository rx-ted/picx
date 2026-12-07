import { z } from '@hono/zod-openapi';

export const ErrorResponseSchema = z
  .object({
    code: z.number().int(),
    msg: z.string(),
    data: z.null().optional(),
  })
  .openapi('ErrorResponse');

export const OkResponseSchema = <T extends z.ZodTypeAny>(data: T) =>
  z.object({
    code: z.literal(200),
    msg: z.string(),
    data,
  });

export const ApiErrorResponses = {
  400: {
    description: 'Bad request',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  401: {
    description: 'Unauthorized',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  403: {
    description: 'Forbidden',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  404: {
    description: 'Not found',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  409: {
    description: 'Conflict',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  410: {
    description: 'Gone',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  413: {
    description: 'Payload too large',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  415: {
    description: 'Unsupported media type',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  429: {
    description: 'Too many requests',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
  500: {
    description: 'Internal server error',
    content: { 'application/json': { schema: ErrorResponseSchema } },
  },
} as const;

export const okJson = <T extends z.ZodTypeAny>(data: T, description = 'OK') => ({
  200: {
    description,
    content: {
      'application/json': {
        schema: OkResponseSchema(data),
      },
    },
  },
});
