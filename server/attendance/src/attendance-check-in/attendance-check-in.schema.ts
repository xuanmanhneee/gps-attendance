import type { FastifySchema } from 'fastify';

export const CHECK_IN_REQUEST_SCHEMA: FastifySchema = {
  body: {
    type: 'object',
    required: ['sessionId', 'location', 'device'],
    additionalProperties: false,
    properties: {
      sessionId: { type: 'integer' },
      qrToken: { type: 'string', maxLength: 2048 },
      location: {
        type: 'object',
        required: [
          'latitude',
          'longitude',
          'accuracy',
          'timestamp',
          'isMockLocation',
        ],
        additionalProperties: false,
        properties: {
          latitude: { type: 'number', minimum: -90, maximum: 90 },
          longitude: { type: 'number', minimum: -180, maximum: 180 },
          accuracy: { type: 'number', minimum: 0, maximum: 100 },
          timestamp: { type: 'integer', minimum: 0 },
          isMockLocation: { type: 'boolean' },
        },
      },
      device: {
        type: 'object',
        required: ['deviceId', 'platform', 'model'],
        additionalProperties: false,
        properties: {
          deviceId: { type: 'string', minLength: 1 },
          platform: { type: 'string', enum: ['android', 'ios'] },
          model: { type: 'string', minLength: 1 },
        },
      },
      integrity: {
        type: 'object',
        additionalProperties: false,
        properties: {
          integrityToken: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
          },
          nonce: {
            anyOf: [
              { type: 'string', maxLength: 128 },
              { type: 'null' },
            ],
          },
          appAttestKeyId: {
            anyOf: [{ type: 'string', maxLength: 256 }, { type: 'null' }],
          },
          appAttestObject: {
            anyOf: [{ type: 'string', maxLength: 32768 }, { type: 'null' }],
          },
          appAttestAssertion: {
            anyOf: [{ type: 'string', maxLength: 32768 }, { type: 'null' }],
          },
        },
      },
    },
  },
};
