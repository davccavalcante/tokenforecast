/**
 * The single error type raised by Token Forecast.
 *
 * Every refusal carries a stable, machine-readable {@link TokenForecastError.code}. Branch on the
 * code, never on the message; messages are for humans and may change between releases.
 *
 * @packageDocumentation
 */

/** The stable set of error codes Token Forecast can raise. */
export type TokenForecastErrorCode =
  | 'ERR_INVALID_INPUT'
  | 'ERR_INSUFFICIENT_DATA'
  | 'ERR_UNKNOWN_MODEL'
  | 'ERR_NOT_FOUND';

/** A structured, code-tagged error. The only error type the library throws on purpose. */
export class TokenForecastError extends Error {
  /** Stable machine-readable error code, for example `'ERR_INSUFFICIENT_DATA'`. */
  readonly code: TokenForecastErrorCode;
  /** Optional structured details, safe to log; never contains secrets. */
  readonly details?: Readonly<Record<string, unknown>>;

  constructor(
    message: string,
    code: TokenForecastErrorCode,
    details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = 'TokenForecastError';
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /** Builds a `'ERR_INVALID_INPUT'` error, for a malformed event, series, or option. */
  static invalidInput(
    message: string,
    details?: Readonly<Record<string, unknown>>,
  ): TokenForecastError {
    return new TokenForecastError(message, 'ERR_INVALID_INPUT', details);
  }

  /** Builds a `'ERR_INSUFFICIENT_DATA'` error, when a series is too short to forecast or decompose. */
  static insufficientData(
    message: string,
    details?: Readonly<Record<string, unknown>>,
  ): TokenForecastError {
    return new TokenForecastError(message, 'ERR_INSUFFICIENT_DATA', details);
  }

  /** Builds a `'ERR_UNKNOWN_MODEL'` error, when a scenario references a model absent from the price book. */
  static unknownModel(
    message: string,
    details?: Readonly<Record<string, unknown>>,
  ): TokenForecastError {
    return new TokenForecastError(message, 'ERR_UNKNOWN_MODEL', details);
  }

  /** Builds a `'ERR_NOT_FOUND'` error, for a missing series, dimension key, or record. */
  static notFound(
    message: string,
    details?: Readonly<Record<string, unknown>>,
  ): TokenForecastError {
    return new TokenForecastError(message, 'ERR_NOT_FOUND', details);
  }
}

/** Type guard: is this value a {@link TokenForecastError}? */
export function isTokenForecastError(value: unknown): value is TokenForecastError {
  return value instanceof TokenForecastError;
}
