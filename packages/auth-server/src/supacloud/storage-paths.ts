const STORAGE_PATH_SEPARATOR = /[\\/]/u;
const STORAGE_PATH_CONTROL = /[\u0000-\u001f\u007f]/u;
const ENCODED_STORAGE_PATH_SEPARATOR = /%(?:25)*(?:2f|5c)/iu;
const ENCODED_STORAGE_PATH_CONTROL = /%(?:25)*(?:0[0-9a-f]|1[0-9a-f]|7f)/iu;
const ENCODED_STORAGE_DOT_SEGMENT = /^(?:\.|%(?:25)*2e){1,2}$/iu;
const SUPABASE_STORAGE_BUCKET_ID = /^[\w!.*'() &$@=;:+,?-]{1,100}$/u;

export function pathSegment(value: string) {
  return encodeURIComponent(value);
}

export function storageBucketSegment(bucketId: string) {
  if (bucketId === '.' || bucketId === '..' || !SUPABASE_STORAGE_BUCKET_ID.test(bucketId)) {
    throw new TypeError('Storage bucket ID is invalid');
  }
  return pathSegment(bucketId);
}

function unsafeStorageObjectSegment(segment: string) {
  if (!segment) return true;
  const normalized = segment.normalize('NFKC');
  if (normalized === '.' || normalized === '..'
    || STORAGE_PATH_SEPARATOR.test(normalized)
    || STORAGE_PATH_CONTROL.test(normalized)
    || ENCODED_STORAGE_PATH_SEPARATOR.test(normalized)
    || ENCODED_STORAGE_PATH_CONTROL.test(normalized)
    || ENCODED_STORAGE_DOT_SEGMENT.test(normalized)) return true;

  try {
    const decoded = decodeURIComponent(segment).normalize('NFKC');
    return decoded === '.' || decoded === '..'
      || STORAGE_PATH_SEPARATOR.test(decoded)
      || STORAGE_PATH_CONTROL.test(decoded);
  } catch {
    // Malformed percent text is encoded as a literal percent by pathSegment().
    return false;
  }
}

export function storageObjectPath(bucketId: string, filePath: string) {
  const fileSegments = filePath.split('/');
  if (fileSegments.some(unsafeStorageObjectSegment)) {
    throw new TypeError('Storage object path contains an unsafe segment');
  }
  return [storageBucketSegment(bucketId), ...fileSegments.map(pathSegment)].join('/');
}

export function storageSignedUrlExpiry(expiresIn: number) {
  if (!Number.isSafeInteger(expiresIn) || expiresIn <= 0) {
    throw new TypeError('Storage signed URL expiry must be a positive safe integer');
  }
  return expiresIn;
}

export function storageSignedUrl(value: unknown, storageUrl: string) {
  if (typeof value !== 'string' || value !== value.trim() || !value
    || STORAGE_PATH_CONTROL.test(value)
    || (!value.startsWith('/') && !/^https?:\/\//i.test(value))
    || value.startsWith('//')) {
    throw new Error('Storage sign URL response did not contain a valid signedURL');
  }
  try {
    const parsed = new URL(value, storageUrl);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
  } catch {
    throw new Error('Storage sign URL response did not contain a valid signedURL');
  }
  return value;
}
