import { Inject, Injectable } from '@nestjs/common';
import { connect } from 'node:net';
import { ApiError } from '../../common/api-error';
import { APP_CONFIG, AppConfig } from '../../config';

export interface ScanResult {
  clean: boolean;
  signature?: string;
}

/** Antivirus hook (ATTACH_SCAN=on). Replace the provider in tests or for another engine. */
export abstract class AttachmentScanner {
  abstract scan(bytes: Buffer): Promise<ScanResult>;
}

/** ClamAV over its TCP INSTREAM protocol (clamd, port 3310). A scanner that cannot be reached fails the upload (503). */
@Injectable()
export class ClamavScanner extends AttachmentScanner {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    super();
  }

  scan(bytes: Buffer): Promise<ScanResult> {
    const { host, port } = this.config.attachScan;
    return new Promise<ScanResult>((resolve, reject) => {
      const socket = connect({ host, port });
      let reply = '';
      const fail = (e: Error) => {
        socket.destroy();
        reject(new ApiError('UNAVAILABLE', 'The antivirus scanner is not available', { reason: e.message }));
      };
      socket.setTimeout(20_000, () => fail(new Error('timeout')));
      socket.on('error', fail);
      socket.on('data', (d) => (reply += d.toString('utf8')));
      socket.on('end', () => {
        const text = reply.replace(/\0/g, '').trim();
        if (/OK$/.test(text)) resolve({ clean: true });
        else if (/FOUND$/.test(text)) resolve({ clean: false, signature: text.replace(/^stream:\s*/, '').replace(/\s*FOUND$/, '') });
        else fail(new Error(`unexpected reply: ${text.slice(0, 80)}`));
      });
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        for (let i = 0; i < bytes.length; i += 65536) {
          const chunk = bytes.subarray(i, i + 65536);
          const len = Buffer.alloc(4);
          len.writeUInt32BE(chunk.length);
          socket.write(len);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4));
      });
    });
  }
}
