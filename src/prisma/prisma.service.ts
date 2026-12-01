import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '../generated/prisma/client.js';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { measurePerformance } from '../common/http/request-performance.js';

type PgConnection = Awaited<ReturnType<PrismaPg['connect']>>;

function measureSql(connection: Pick<PgConnection, 'queryRaw' | 'executeRaw'>) {
  const queryRaw = connection.queryRaw.bind(connection);
  const executeRaw = connection.executeRaw.bind(connection);
  connection.queryRaw = (query) => measurePerformance('db_sql', () => queryRaw(query));
  connection.executeRaw = (query) => measurePerformance('db_sql', () => executeRaw(query));
}

class InstrumentedPrismaPg extends PrismaPg {
  override async connect() {
    const adapter = await super.connect();
    measureSql(adapter);
    const startTransaction = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = async (isolationLevel) => {
      const tx = await startTransaction(isolationLevel);
      measureSql(tx);
      return tx;
    };
    return adapter;
  }
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnApplicationShutdown, OnModuleInit
{
  private readonly logger = new Logger(PrismaService.name);

  constructor(configService: ConfigService) {
    const connectionString =
      configService.get<string>('DATABASE_URL_POOLED') ??
      configService.get<string>('DATABASE_URL');

    if (!connectionString) {
      throw new Error(
        'DATABASE_URL_POOLED or DATABASE_URL must be configured.',
      );
    }

    const rate = Number(configService.get<string>('PERFORMANCE_SAMPLE_RATE', '0'));
    const Adapter = Number.isFinite(rate) && rate > 0 ? InstrumentedPrismaPg : PrismaPg;
    const adapter = new Adapter({ connectionString });

    super({
      adapter,
      log:
        configService.get<string>('PRISMA_QUERY_LOG') === 'true'
          ? ['query', 'error', 'warn']
          : ['error', 'warn'],
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Prisma connected successfully');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
    this.logger.log('Prisma disconnected successfully');
  }
}
