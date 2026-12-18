let csrfToken: string | null = null;

export const csrfTokenService = {
  get(): string | null {
    return csrfToken;
  },

  set(token: string): void {
    csrfToken = token;
  },

  clear(): void {
    csrfToken = null;
  },
};
