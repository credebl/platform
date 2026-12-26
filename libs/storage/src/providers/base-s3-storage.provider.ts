import { HttpException, HttpStatus } from '@nestjs/common';

import { Buffer } from 'node:buffer';
import { IStorageService, IStoredFile, IStoredObject } from '../storage.interface';
import { RpcException } from '@nestjs/microservices';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3';

function extToMimeType(ext: string): string {
  const mime: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    bmp: 'image/bmp',
    pdf: 'application/pdf',
    csv: 'text/csv',
    json: 'application/json',
    txt: 'text/plain',
    html: 'text/html',
    xml: 'application/xml',
    zip: 'application/zip',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  };
  return mime[ext.toLowerCase()] ?? 'application/octet-stream';
}

export abstract class BaseS3StorageService implements IStorageService {
  protected abstract getS3Client(): Promise<S3Client>;
  protected abstract getPublicS3Client(): Promise<S3Client>;
  protected abstract getStoreObjectS3Client(): Promise<S3Client>;

  abstract getPublicUrl(bucketName: string, fileKey: string): string;

  abstract getObjectUrl(bucketName: string, objectKey: string): string;

  /**
   * Percent-encodes each path segment of an object key so the URL resolves to exactly that key.
   * Keys can contain characters that are already encoded (for example "%20" from an encoded filename),
   * and those must be encoded again, because the server decodes the URL once.
   */
  protected encodeKeyForUrl(key: string): string {
    return key.split('/').map(encodeURIComponent).join('/');
  }

  async uploadFileToS3Bucket(
    fileBuffer: Buffer,
    ext: string,
    filename: string,
    bucketName: string,
    encoding: string,
    pathAWS: string = ''
  ): Promise<string> {
    const publicClient = await this.getPublicS3Client();
    const timestamp = Date.now();
    const fileKey = `${pathAWS}/${encodeURIComponent(filename)}-${timestamp}.${ext}`;
    try {
      await publicClient.send(
        new PutObjectCommand({
          Bucket: `${bucketName}`,
          Key: fileKey,
          Body: fileBuffer,
          ContentEncoding: encoding,
          ContentType: extToMimeType(ext)
        })
      );
      return this.getPublicUrl(bucketName, fileKey);
    } catch (error) {
      throw new HttpException(error, HttpStatus.SERVICE_UNAVAILABLE);
    }
  }

  async uploadCsvFile(key: string, body: unknown): Promise<void> {
    const s3 = await this.getS3Client();
    let data: string;
    if ('string' === typeof body) {
      data = body;
    } else if (Buffer.isBuffer(body)) {
      data = (body as Buffer).toString('utf-8');
    } else {
      data = JSON.stringify(body);
    }

    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: process.env.FILE_SHARING_BUCKET,
          Key: key,
          Body: data
        })
      );
    } catch (error) {
      throw new RpcException(error.response ? error.response : error);
    }
  }

  async getFile(key: string): Promise<IStoredFile> {
    const s3 = await this.getS3Client();
    try {
      return await s3.send(
        new GetObjectCommand({
          Bucket: process.env.FILE_SHARING_BUCKET,
          Key: key
        })
      );
    } catch (error) {
      throw new RpcException(error.response ? error.response : error);
    }
  }

  async deleteFile(key: string): Promise<void> {
    const s3 = await this.getS3Client();
    try {
      await s3.send(
        new DeleteObjectCommand({
          Bucket: process.env.FILE_SHARING_BUCKET,
          Key: key
        })
      );
    } catch (error) {
      throw new RpcException(error.response ? error.response : error);
    }
  }

  async storeObject(persistent: boolean, key: string, body: unknown): Promise<IStoredObject> {
    const s3StoreObject = await this.getStoreObjectS3Client();
    const objKey: string = persistent.valueOf() ? `persist/${key}` : `default/${key}`;
    const bucket = process.env.STOREOBJECT_BUCKET;

    try {
      await s3StoreObject.send(
        new PutObjectCommand({
          Bucket: bucket,
          Body: Buffer.from(JSON.stringify(body)),
          Key: objKey,
          ContentEncoding: 'base64',
          ContentType: 'application/json'
        })
      );
      return { Key: objKey, Bucket: bucket, Location: this.getObjectUrl(bucket, objKey) };
    } catch (error) {
      throw new RpcException(error.response ? error.response : error);
    }
  }
}
