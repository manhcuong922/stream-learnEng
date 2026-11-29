// HTTP cho âm thanh: upload/xoá file (chỉ admin trên máy chạy) và phát file đã upload.
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname } from 'node:path';
import { AUDIO_MIME, MAX_UPLOAD_BYTES, type AudioType } from '../shared/audio.js';
import type { AudioService } from './audio.js';

const json = (res: ServerResponse, status: number, body: unknown) =>
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify(body));

/**
 * Chặn trang web lạ trong trình duyệt gửi request vào localhost:
 * - bắt buộc header X-Admin (header tuỳ chỉnh → trình duyệt phải preflight, server không trả CORS → bị chặn);
 * - Origin (nếu có) phải là localhost.
 */
export function isAdminRequest(req: IncomingMessage, isAllowedOrigin: (origin: string | undefined) => boolean): boolean {
  return req.headers['x-admin'] === '1' && isAllowedOrigin(req.headers.origin);
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer | 'too-large'> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] ?? 0);
    if (declared > limit) {
      req.resume();
      resolve('too-large');
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        resolve('too-large');
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** Trả true nếu request thuộc phần âm thanh và đã được xử lý. */
export async function handleAudioHttp(
  req: IncomingMessage,
  res: ServerResponse,
  audio: AudioService,
  isAllowedOrigin: (origin: string | undefined) => boolean,
): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://x');
  const path = url.pathname;

  if (path === '/api/audio' && req.method === 'GET') {
    json(res, 200, audio.view());
    return true;
  }

  if (path === '/api/audio/files' && req.method === 'POST') {
    if (!isAdminRequest(req, isAllowedOrigin)) return json(res, 403, { error: 'Chỉ trang admin trên máy chạy được upload' }), true;
    const body = await readBody(req, MAX_UPLOAD_BYTES);
    if (body === 'too-large') return json(res, 413, { error: `File quá lớn (tối đa ${MAX_UPLOAD_BYTES / 1024 / 1024}MB)` }), true;
    const result = await audio.upload(url.searchParams.get('name') ?? 'audio', body);
    json(res, result.ok ? 201 : result.status, result.ok ? result.file : { error: result.error });
    return true;
  }

  const del = /^\/api\/audio\/files\/([^/]+)$/.exec(path);
  if (del && req.method === 'DELETE') {
    if (!isAdminRequest(req, isAllowedOrigin)) return json(res, 403, { error: 'Chỉ trang admin trên máy chạy được xoá' }), true;
    const result = await audio.remove(decodeURIComponent(del[1]!));
    json(res, result.ok ? 200 : result.status, result.ok ? { ok: true } : { error: result.error });
    return true;
  }

  const media = /^\/media\/([^/]+)$/.exec(path);
  if (media && (req.method === 'GET' || req.method === 'HEAD')) {
    const file = audio.filePath(decodeURIComponent(media[1]!));
    if (!file) {
      res.writeHead(404).end('Not found');
      return true;
    }
    const type = extname(file).slice(1) as AudioType;
    res.writeHead(200, { 'content-type': AUDIO_MIME[type], 'cache-control': 'no-store' }).end(await readFile(file));
    return true;
  }

  return false;
}
