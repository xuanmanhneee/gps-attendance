export type AccountStatus = 'active' | 'locked' | 'disabled';

export interface Account {
  id: number;
  userId: number;
  username: string;
  passwordHash: string;
  status: AccountStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateAccountInput {
  groupId: 'participant' | 'organizer';
  userId: number;
  username: string;
  passwordHash: string;
}

export interface CreateAccountWithUserInput {
  groupId: 'participant' | 'organizer';
  code: string;
  fullname: string;
  unitId: number;
  username: string;
  password: string;
}
