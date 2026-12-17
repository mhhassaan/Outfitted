import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';

/** Recursively turns bigint into decimal strings so JSON.stringify never throws (SRS 5.2.1 Money/BigInt). */
export function serializeBigInt(value: unknown, depth = 0): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (value === null || typeof value !== 'object' || depth > 64) return value;
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  if (typeof (value as { toJSON?: unknown }).toJSON === 'function') return value; // Decimal, Date-like
  if (Array.isArray(value)) return value.map((v) => serializeBigInt(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = serializeBigInt(v, depth + 1);
  return out;
}

@Injectable()
export class BigIntSerializerInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((v) => serializeBigInt(v)));
  }
}
