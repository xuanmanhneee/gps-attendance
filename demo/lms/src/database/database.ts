import { SqliteLmsRepository } from "./sqlite-lms.repository.ts";

export interface DatabaseModule {
  repository: SqliteLmsRepository;
  close(): void;
}
export function createDatabase(path: string): DatabaseModule {
  const repository = new SqliteLmsRepository(path);
  repository.seed();
  repository.sync.installTriggers();
  return { repository, close: () => repository.close() };
}
