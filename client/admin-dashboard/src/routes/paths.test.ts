import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getHomePath, ROUTE_PATHS } from './paths.ts';

describe('getHomePath', () => {
  it('sends organizers to their attendance sessions', () => {
    assert.equal(getHomePath('organizer'), ROUTE_PATHS.attendanceSessions);
  });

  it('sends administrators to the dashboard', () => {
    assert.equal(getHomePath('admin'), ROUTE_PATHS.overview);
  });
});
