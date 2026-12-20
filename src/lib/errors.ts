function containsError(resultOrError: unknown, pattern: RegExp, fields: string[]): boolean {
  const seen = new WeakSet<object>();

  function containsFailure(value: unknown): boolean {
    if (!value || typeof value !== 'object' || seen.has(value)) return false;
    seen.add(value);

    const error = value as Record<string, unknown>;
    const matches = fields.some(
      (field) => typeof error[field] === 'string' && pattern.test(error[field]),
    );
    return matches || containsFailure(error.cause) || containsFailure(error.errors)
      || Object.values(error).some(containsFailure);
  }

  return containsFailure(resultOrError);
}

export function isConditionalFailure(resultOrError: unknown): boolean {
  return containsError(resultOrError, /ConditionalCheckFailed/i, ['errorType', 'message']);
}

export function isAuthFailure(resultOrError: unknown): boolean {
  const error = typeof resultOrError === 'string' ? { message: resultOrError } : resultOrError;
  return containsError(error, /unauthorized|not\s*authorized|token.{0,50}expired|expired.{0,50}token|session expired/i, [
    'errorType', 'message', 'name', 'code',
  ]);
}
