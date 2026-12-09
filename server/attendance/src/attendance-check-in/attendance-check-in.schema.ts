import type { FastifySchema } from 'fastify';

export const CHECK_IN_REQUEST_SCHEMA: FastifySchema = {
  body: {
    type: 'object',
    required: ['sessionId', 'location', 'device'],
    additionalProperties: false,
    properties: {
      sessionId: { type: 'integer' },
      qrToken: { type: 'string', maxLength: 2048 },
      bleEvidence: {
        type: 'object',
        required: ['bluetoothEnabled', 'detected'],
        additionalProperties: false,
        properties: {
          bluetoothEnabled: { type: 'boolean' },
          detected: { type: 'boolean' },
          sessionShortId: {
            type: 'string',
            pattern: '^[0-9a-fA-F]{8}$',
          },
          floor: { type: 'integer', minimum: -5, maximum: 120 },
          rssi: { type: 'number', minimum: -127, maximum: 0 },
          rollingToken: {
            type: 'string',
            pattern: '^[0-9a-fA-F]{10}$',
          },
          scanDurationMs: { type: 'integer', minimum: 0, maximum: 10000 },
          advertisementType: {
            type: 'string',
            enum: ['ANDROID_SERVICE_DATA', 'IOS_ROTATING_UUID'],
          },
        },
      },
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
