export type AdminUser = {
  id: number;
  code: string;
  fullname: string;
  unitId: number;
};

export type CreateAccountWithUserRequest = {
  code: string;
  fullname: string;
  groupId: 'organizer' | 'participant';
  unitId: number;
  username: string;
  password: string;
};
