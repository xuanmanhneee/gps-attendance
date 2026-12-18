const ACCESS_TOKEN_KEY = 'token';
const REFRESH_SESSION_MARKER = 'adminAuthSession';

let accessToken: string | null = null;

export const tokenService = {
  get(): string | null {
    return accessToken;
  },

  getRefresh(): string | null {
    return (
      sessionStorage.getItem(REFRESH_SESSION_MARKER) ??
      localStorage.getItem(REFRESH_SESSION_MARKER)
    );
  },

  set(token: string, rememberMe = false): void {
    this.remove();
    accessToken = token;
    const storage = rememberMe ? localStorage : sessionStorage;
    storage.setItem(REFRESH_SESSION_MARKER, 'cookie');
  },

  replace(token: string): void {
    accessToken = token;
  },

  remove(): void {
    accessToken = null;
    for (const storage of [localStorage, sessionStorage]) {
      storage.removeItem(ACCESS_TOKEN_KEY);
      storage.removeItem('refreshToken');
      storage.removeItem(REFRESH_SESSION_MARKER);
    }
  },
};
