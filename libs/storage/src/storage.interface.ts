export interface IStoredFileBody {
  transformToString(encoding?: string): Promise<string>;
}

export interface IStoredFile {
  Body?: IStoredFileBody;
}

export interface IStoredObject {
  Key: string;
  Location: string;
  Bucket?: string;
}

export interface IStorageService {
  uploadFileToS3Bucket(
    fileBuffer: Buffer,
    ext: string,
    filename: string,
    bucketName: string,
    encoding: string,
    pathAWS?: string
  ): Promise<string>;

  uploadCsvFile(key: string, body: unknown): Promise<void>;

  getFile(key: string): Promise<IStoredFile>;

  deleteFile(key: string): Promise<void>;

  storeObject(persistent: boolean, key: string, body: unknown): Promise<IStoredObject>;
}
