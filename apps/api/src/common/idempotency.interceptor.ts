import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, from, of } from 'rxjs';
import { Request, Response } from 'express';

interface Stored {
  at: number;
  status: number;
  result: Promise<{ status: number; body: unknown }>;
}

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_KEYS = 5000;

/**
 * Idempotency-Key for POST calls. A repeat of the same call (same user, same path, same key) in 24 hours gets the first
 * answer again and does not run a second time. Calls without the header run as usual. The store lives in this process.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly store = new Map<string, Stored>();

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { principal?: { userId: string } }>();
    const key = req.header('idempotency-key');
    if (req.method !== 'POST' || !key || !req.principal) return next.handle();
    const res = http.getResponse<Response>();
    const full = `${req.principal.userId}|${req.path}|${key.slice(0, 200)}`;
    this.sweep();
    const hit = this.store.get(full);
    if (hit) {
      return from(
        hit.result.then((r) => {
          res.status(r.status);
          res.setHeader('Idempotent-Replay', 'true');
          return r.body;
        }),
      );
    }
    let resolve!: (v: { status: number; body: unknown }) => void;
    let reject!: (e: unknown) => void;
    const result = new Promise<{ status: number; body: unknown }>((a, b) => {
      resolve = a;
      reject = b;
    });
    result.catch(() => undefined);
    this.store.set(full, { at: Date.now(), status: 0, result });
    return new Observable((sub) => {
      next.handle().subscribe({
        next: (body) => {
          resolve({ status: res.statusCode, body });
          sub.next(body);
        },
        error: (e) => {
          // A failed call may be tried again with the same key.
          this.store.delete(full);
          reject(e);
          sub.error(e);
        },
        complete: () => sub.complete(),
      });
    });
  }

  private sweep(): void {
    if (this.store.size < MAX_KEYS) return;
    const now = Date.now();
    for (const [k, v] of this.store) if (now - v.at > TTL_MS) this.store.delete(k);
    if (this.store.size >= MAX_KEYS) this.store.delete(this.store.keys().next().value as string);
  }
}
