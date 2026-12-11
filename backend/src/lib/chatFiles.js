// Chat attachments (Madde 13): PDFs, images and videos.
// The type is checked from the first bytes of the file, not only from what the browser
// says, so a program renamed to "photo.jpg" is refused. Files go to a private bucket
// and are read back only through the backend after the chat access check.

const BUCKET = 'chat-attachments';
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_NAME_LENGTH = 120;

// type -> does the start of the file look like it?
const SIGNATURES = {
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/gif': (b) => ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString('latin1')),
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  'video/mp4': (b) => b.subarray(4, 8).toString('latin1') === 'ftyp',
  'video/quicktime': (b) => b.subarray(4, 8).toString('latin1') === 'ftyp' || b.subarray(4, 8).toString('latin1') === 'moov',
  'video/webm': (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
};

const ALLOWED_TYPES = Object.keys(SIGNATURES);

const EXTENSION = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

// "../../My photo (1).JPG" -> "My photo (1).JPG". Only the shown name; the stored path is made by us.
function cleanFileName(name, type) {
  const base = String(name || '').split(/[\\/]/).pop()
    .replace(/[\u0000-\u001f\u007f"<>|*?:]/g, '')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return base || `attachment.${EXTENSION[type] || 'bin'}`;
}

// Checks an upload. -> { type, size, name } or { error: { status, message } }
function checkAttachment({ buffer, contentType, name }) {
  const fail = (status, message) => ({ error: { status, message } });
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return fail(400, 'The file is empty');
  if (buffer.length > MAX_FILE_BYTES) return fail(413, 'Files can be at most 10 MB');

  const type = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_TYPES.includes(type)) return fail(415, 'Only PDF files, images (PNG, JPG, GIF, WebP) and videos (MP4, MOV, WebM) can be sent');
  if (!SIGNATURES[type](buffer)) return fail(415, 'The file does not match its type');

  return { type, size: buffer.length, name: cleanFileName(name, type) };
}

// conversations/12/1733912345678-1a2b3c.pdf
function storagePath(conversationId, type, random = Math.random().toString(36).slice(2, 10)) {
  return `conversations/${conversationId}/${Date.now()}-${random}.${EXTENSION[type] || 'bin'}`;
}

const kindOf = (type) => (type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'video' : 'file');

module.exports = { BUCKET, MAX_FILE_BYTES, ALLOWED_TYPES, checkAttachment, cleanFileName, storagePath, kindOf };
