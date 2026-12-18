export interface FastifyHttpReply {
  statusCode: number;
  code(statusCode: number): this;
  header(name: string, value: string | string[]): this;
  send(payload?: unknown): this;
}

export interface FastifyHttpRequest {
  method: string;
  url: string;
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}
