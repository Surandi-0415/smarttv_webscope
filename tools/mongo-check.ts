import { env } from '../src/config/env';
import {
  closeMongoClient,
  getMongoDb,
  initMongoClient,
  listMongoCollections,
  resolveCollectionName,
} from '../src/db/mongoClient';

async function main(): Promise<void> {
  console.log('Checking MongoDB connectivity...');
  console.log(`  CLM DB            : ${env.mongo.clmDb}`);
  console.log(`  Fulfilment DB     : ${env.mongo.fulfilmentDb}`);
  console.log(`  PSO DB            : ${env.mongo.psoDb}`);
  console.log(`  TLS               : ${env.mongo.tls} (insecure=${env.mongo.tlsInsecure})`);
  console.log(`  Direct Connection : ${env.mongo.directConnection}`);

  await initMongoClient();

  const allCollections = await listMongoCollections(env.mongo.clmDb);
  const viuRelated = allCollections
    .filter((name) => /viu|prov|ott/i.test(name))
    .sort((a, b) => a.localeCompare(b));
  console.log(`\nViU/Provisioning collections in "${env.mongo.clmDb}":`);
  for (const name of viuRelated) {
    console.log(`  - ${name}`);
  }

  const checks: Array<{
    label: string;
    db: string;
    preferred: string;
    patterns: RegExp[];
  }> = [
    {
      label: '3.1 CLM Order',
      db: env.mongo.clmDb,
      preferred: env.mongo.collections.clmOrder,
      patterns: [/^viuclmorder$/i, /viu.*clm.*order$/i],
    },
    {
      label: '3.2a Fulfilment Order',
      db: env.mongo.fulfilmentDb,
      preferred: env.mongo.collections.fulfilmentOrder,
      patterns: [/^viuclmfulfilmentorder$/i, /viu.*fulfilment.*order$/i],
    },
    {
      label: '3.2b Provisioning Request',
      db: env.mongo.psoDb,
      preferred: env.mongo.collections.provisioningRequest,
      patterns: [/^viuclmprovision(ing)?request$/i, /^provisioningrequest$/i, /viu.*provision.*request$/i],
    },
    {
      label: '3.3 PSO Callback',
      db: env.mongo.fulfilmentDb,
      preferred: env.mongo.collections.callback,
      patterns: [/^viuclmpostprovisioncallback$/i, /viu.*postprovision.*callback$/i, /viu.*callback$/i],
    },
  ];

  console.log('\nResolved target collections:');
  for (const check of checks) {
    const resolved = await resolveCollectionName(check.db, check.preferred, check.patterns);
    const db = await getMongoDb(check.db);
    const exists = allCollections.includes(resolved);
    const count = exists ? await db.collection(resolved).estimatedDocumentCount() : 0;
    console.log(
      `  [${exists ? 'OK' : 'NOT FOUND'}] ${check.label}: ${check.db}.${resolved} (~${count} docs)`
    );
  }
}

main()
  .catch((err) => {
    console.error('MongoDB check failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeMongoClient();
  });
