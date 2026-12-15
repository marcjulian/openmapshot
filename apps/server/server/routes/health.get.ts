import { defineHandler, defineRouteMeta } from 'nitro';

defineRouteMeta({
  openAPI: {
    tags: ['System'],
    summary: 'Health check',
    description:
      'Liveness and readiness check. Always publicly accessible without credentials or rate limiting.',
    responses: {
      200: {
        description: 'Server is healthy',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['status'],
              properties: {
                status: { type: 'string', enum: ['ok'] },
              },
            },
          },
        },
      },
    },
  },
});

export default defineHandler(() => {
  return { status: 'ok' };
});
