export type AdminUser = {
  id: number;
  code: string;
  fullname: string;
  unitId: number;
};

export type CreateAccountWithUserRequest = {
  code: string;
  fullname: string;
  login: 'dashboard.login' | 'mobile.login';
  unitId: number;
  username: string;
  password: string;
};
