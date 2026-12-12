const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} = require('@aws-sdk/client-s3');

function createContentStudioObjects(env = process.env) {
  const endpoint = env.CONTENT_STUDIO_S3_ENDPOINT;
  const accessKeyId = env.CONTENT_STUDIO_S3_ACCESS_KEY_ID;
  const secretAccessKey = env.CONTENT_STUDIO_S3_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error('Content Studio private S3 configuration is incomplete');
  }

  const client = new S3Client({
    endpoint,
    region: env.CONTENT_STUDIO_S3_REGION || 'garage',
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  const bucket = env.CONTENT_STUDIO_S3_BUCKET || 'office-content-studio';

  function send(Command, key, fields = {}, abortSignal) {
    return client.send(
      new Command({ Bucket: bucket, Key: key, ...fields }),
      { abortSignal },
    );
  }

  return {
    put(key, body, { contentType, contentLength, signal }) {
      return send(PutObjectCommand, key, {
        Body: body,
        ContentType: contentType,
        ContentLength: contentLength,
      }, signal);
    },
    get(key, { range, signal } = {}) {
      return send(GetObjectCommand, key, { Range: range }, signal);
    },
    head(key, { signal } = {}) {
      return send(HeadObjectCommand, key, {}, signal);
    },
    remove(key, { signal } = {}) {
      return send(DeleteObjectCommand, key, {}, signal);
    },
  };
}

module.exports = { createContentStudioObjects };
