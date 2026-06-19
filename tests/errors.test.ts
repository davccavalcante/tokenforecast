import { describe, expect, it } from 'vitest';
import { isTokenForecastError, TokenForecastError } from '../src/errors.js';

describe('TokenForecastError', () => {
  it('carries a stable code and optional details', () => {
    const error = TokenForecastError.insufficientData('too short', { buckets: 2 });
    expect(error).toBeInstanceOf(TokenForecastError);
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('ERR_INSUFFICIENT_DATA');
    expect(error.details).toEqual({ buckets: 2 });
    expect(error.name).toBe('TokenForecastError');
  });

  it('exposes a factory per code', () => {
    expect(TokenForecastError.invalidInput('x').code).toBe('ERR_INVALID_INPUT');
    expect(TokenForecastError.unknownModel('x').code).toBe('ERR_UNKNOWN_MODEL');
    expect(TokenForecastError.notFound('x').code).toBe('ERR_NOT_FOUND');
  });

  it('omits details when not provided', () => {
    expect(TokenForecastError.invalidInput('x').details).toBeUndefined();
  });

  it('guards with a type narrowing helper', () => {
    expect(isTokenForecastError(TokenForecastError.notFound('x'))).toBe(true);
    expect(isTokenForecastError(new Error('plain'))).toBe(false);
    expect(isTokenForecastError('nope')).toBe(false);
  });
});
