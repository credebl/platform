import * as http from 'node:http';

import { AddressInfo } from 'node:net';

export interface IRecordedRequest {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

/**
 * Minimal in-process S3-compatible server (path-style PutObject/GetObject/DeleteObject).
 * Lets the storage providers be tested end to end with the real AWS SDK v3 client and no network.
 */
export class FakeS3Server {
  readonly objects = new Map<string, Buffer>();
  readonly requests: IRecordedRequest[] = [];
  private server: http.Server;

  async start(): Promise<string> {
    this.server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => this.handle(req, res, Buffer.concat(chunks)));
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  reset(): void {
    this.objects.clear();
    this.requests.length = 0;
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse, body: Buffer): void {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    this.requests.push({ method: req.method ?? '', path, headers: req.headers, body });

    // aws-chunked uploads are not produced because checksums are WHEN_REQUIRED; store the raw body
    if ('PUT' === req.method) {
      this.objects.set(path, body);
      res.writeHead(200, { ETag: '"fake-etag"' });
      res.end();
      return;
    }
    if ('GET' === req.method) {
      const object = this.objects.get(path);
      if (!object) {
        res.writeHead(404, { 'content-type': 'application/xml' });
        res.end(
          '<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>'
        );
        return;
      }
      res.writeHead(200, { 'content-length': object.length, 'content-type': 'application/octet-stream' });
      res.end(object);
      return;
    }
    if ('DELETE' === req.method) {
      this.objects.delete(path);
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(405);
    res.end();
  }
}
