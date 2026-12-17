declare module 'oracledb' {
  export type BindParameters = Record<string, unknown> | unknown[];

  export interface PoolAttributes {
    user: string;
    password: string;
    connectString: string;
    poolMin?: number;
    poolMax?: number;
    poolIncrement?: number;
  }

  export interface ExecuteOptions {
    outFormat?: number;
    autoCommit?: boolean;
    maxRows?: number;
  }

  export interface Result<T = unknown> {
    rows?: T[];
    rowsAffected?: number;
  }

  export interface Connection {
    execute<T = unknown>(
      sql: string,
      bindParams?: BindParameters,
      options?: ExecuteOptions
    ): Promise<Result<T>>;
    close(): Promise<void>;
  }

  export interface Pool {
    getConnection(): Promise<Connection>;
    close(drainTime?: number): Promise<void>;
  }

  export interface OracleClientOptions {
    libDir?: string;
    configDir?: string;
  }

  export const OUT_FORMAT_OBJECT: number;
  export let outFormat: number;

  export function initOracleClient(options?: OracleClientOptions): void;
  export function createPool(poolAttrs: PoolAttributes): Promise<Pool>;
}
