import { ConsoleLogger } from '@nestjs/common';
import { writeRequest } from './request-file';

const HIDDEN_CONTEXTS = [
  'NestFactory',
  'InstanceLoader',
  'RoutesResolver',
  'RouterExplorer',
  'NestApplication',
];

export class AppBootstrapLogger extends ConsoleLogger {
  error(message: unknown, ...args: unknown[]): void {
    super.error(message, ...args);
    const context = args.at(-1);
    const stack = message instanceof Error ? message.stack : args[0];
    void writeRequest({
      level: 'error',
      context:
        typeof context === 'string' && /^[\w.]+$/.test(context)
          ? context
          : 'Server',
      stack:
        typeof stack === 'string'
          ? stack
              .split('\n')
              .filter((line) => /^\s+at /.test(line))
              .slice(0, 12)
          : undefined,
    }).catch(() => console.error('Error log write failed'));
  }

  log(message: any, context?: string): void {
    if (context && HIDDEN_CONTEXTS.includes(context)) {
      return;
    }
    super.log(message, context);
  }
}
