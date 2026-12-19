import type { Actor } from '../../permissions/actor';
export interface AuthenticatedUser extends Actor {
  username: string;
  subject?: string;
  permissions?: string[];
}
