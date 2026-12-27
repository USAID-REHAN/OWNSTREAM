/** The SQLSTATE of an error of Postgres. */
function sqlState(err: unknown): string | undefined {
  const e = err as { code?: string; driverError?: { code?: string } } | null;
  return e?.driverError?.code ?? e?.code;
}

/** True when Postgres refused an insert because of a unique constraint (SQLSTATE 23505). */
export function isUniqueViolation(err: unknown): boolean {
  return sqlState(err) === '23505';
}

/** null in a required column, a number out of range, a character Postgres cannot store, or text that is not of the type. */
const UNUSABLE_VALUE = ['23502', '22003', '22021', '22P02', '22P05'];

/** True when Postgres refused a value of the request itself, so the same request can never work. */
export function isUnusableValue(err: unknown): boolean {
  return UNUSABLE_VALUE.includes(sqlState(err) ?? '');
}
