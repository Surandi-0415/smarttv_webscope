import { Collection, Db, Document, MongoClient, MongoClientOptions } from 'mongodb';
import { env } from '../config/env';

let client: MongoClient | null = null;
const collectionCache = new Map<string, string[]>();

export async function initMongoClient(): Promise<MongoClient> {
  if (client) return client;

  if (!env.mongo.uri || env.mongo.uri.includes('YOUR_MONGO_PASSWORD')) {
    throw new Error(
      'MongoDB URI is not configured in .env (MONGO_URI). Replace YOUR_MONGO_PASSWORD or paste your NoSQLBooster URI, or set MONGO_VERIFY_ENABLED=false.'
    );
  }

  const uriLower = env.mongo.uri.toLowerCase();
  const hasDirectConnectionInUri = uriLower.includes('directconnection=');
  const hasRetryWritesInUri = uriLower.includes('retrywrites=');
  const hasTlsInUri = uriLower.includes('tls=') || uriLower.includes('ssl=');
  const hasTlsInsecureInUri = uriLower.includes('tlsinsecure=');
  const hasTlsAllowInvalidInUri =
    uriLower.includes('tlsallowinvalidcertificates=') ||
    uriLower.includes('tlsallowinvalidhostnames=');

  const options: MongoClientOptions = {
    serverSelectionTimeoutMS: 10_000,
    connectTimeoutMS: 10_000,
  };

  if (!hasDirectConnectionInUri) {
    options.directConnection = env.mongo.directConnection;
  }
  if (!hasRetryWritesInUri) {
    options.retryWrites = false;
  }
  if (env.mongo.tls && !hasTlsInUri) {
    options.tls = true;
  }
  if (env.mongo.tls && env.mongo.tlsInsecure && !hasTlsInsecureInUri && !hasTlsAllowInvalidInUri) {
    options.tlsAllowInvalidCertificates = true;
    options.tlsAllowInvalidHostnames = true;
  }

  client = new MongoClient(env.mongo.uri, options);
  await client.connect();
  return client;
}

export async function getMongoDb(dbName: string): Promise<Db> {
  const active = await initMongoClient();
  return active.db(dbName);
}

export async function listMongoCollections(dbName: string): Promise<string[]> {
  const cached = collectionCache.get(dbName);
  if (cached) return cached;

  const db = await getMongoDb(dbName);
  try {
    const infos = await db.listCollections({}, { nameOnly: true }).toArray();
    const names = infos.map((info) => info.name);
    collectionCache.set(dbName, names);
    return names;
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code === 13) {
      try {
        const infos = await db
          .listCollections({}, { nameOnly: true, authorizedCollections: true })
          .toArray();
        const names = infos.map((info) => info.name);
        collectionCache.set(dbName, names);
        return names;
      } catch {
        return [];
      }
    }
    throw err;
  }
}

/**
 * Resolves the exact case-sensitive collection name in MongoDB, falling back to
 * case-insensitive exact match or regex patterns if the casing differs in ccbs-core.
 */
export async function resolveCollectionName(
  dbName: string,
  preferredName: string,
  fallbackPatterns: RegExp[] = []
): Promise<string> {
  const names = await listMongoCollections(dbName);

  if (names.includes(preferredName)) {
    return preferredName;
  }

  const lower = preferredName.toLowerCase();
  const ciMatch = names.find((n) => n.toLowerCase() === lower);
  if (ciMatch) {
    return ciMatch;
  }

  for (const pattern of fallbackPatterns) {
    const match = names.find((n) => pattern.test(n));
    if (match) {
      return match;
    }
  }

  return preferredName;
}

export async function getMongoCollection<T extends Document = Document>(
  dbName: string,
  collectionName: string,
  fallbackPatterns: RegExp[] = []
): Promise<Collection<T>> {
  const db = await getMongoDb(dbName);
  const resolved = await resolveCollectionName(dbName, collectionName, fallbackPatterns);
  return db.collection<T>(resolved);
}

export async function closeMongoClient(): Promise<void> {
  collectionCache.clear();
  if (client) {
    const closing = client;
    client = null;
    await closing.close();
  }
}
