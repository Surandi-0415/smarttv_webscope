import { env } from '../src/config/env';
import { closeOraclePool, initOraclePool, qualifyTable, queryRows } from '../src/db/oracleClient';

async function main(): Promise<void> {
  console.log('Checking Oracle DB connectivity...');
  console.log(`  Connect String : ${env.oracle.connectString}`);
  console.log(`  User           : ${env.oracle.user}`);
  console.log(`  Schema         : ${env.oracle.schema ?? '(default user schema)'}`);
  console.log(`  Driver Mode    : ${env.oracle.clientLibDir ? 'Thick' : 'Thin'}`);

  await initOraclePool();

  const ping = await queryRows<{ NOW_UTC: Date; DB_USER: string }>(
    `SELECT SYSDATE AS NOW_UTC, USER AS DB_USER FROM DUAL`
  );
  console.log('  Connection OK  :', ping[0]);

  const customerTable = qualifyTable('OTT_CUSTOMER');
  const subsTable = qualifyTable('OTT_SUBSCRIPTIONS');

  const custCount = await queryRows<{ CNT: number }>(
    `SELECT COUNT(*) AS CNT FROM ${customerTable} WHERE ROWNUM <= 1`
  );
  const subsCount = await queryRows<{ CNT: number }>(
    `SELECT COUNT(*) AS CNT FROM ${subsTable} WHERE ROWNUM <= 1`
  );

  console.log(`  ${customerTable} accessible (sample count <= 1):`, custCount[0]?.CNT);
  console.log(`  ${subsTable} accessible (sample count <= 1):`, subsCount[0]?.CNT);
}

main()
  .catch((err) => {
    console.error('Oracle DB check failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeOraclePool();
  });
