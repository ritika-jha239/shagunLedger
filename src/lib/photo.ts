export class PhotoError extends Error {}

const unreadablePhoto = "Couldn't read this photo — try the camera or a JPG";
const jpegPrefix = 'data:image/jpeg;base64,';
const maxBase64Length = 1_500_000;

export function isImageFile(file: Pick<File, 'type' | 'name'>): boolean {
  return /^image\//i.test(file.type) || (
    (!file.type || file.type === 'application/octet-stream') && /\.(?:avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i.test(file.name)
  );
}

export function encodePhoto(encode: (quality: number) => string): string {
  function base64(quality: number) {
    const encoded = encode(quality);
    if (!encoded.startsWith(jpegPrefix)) throw new PhotoError('This browser could not encode the photo as JPEG.');
    return encoded.slice(jpegPrefix.length);
  }

  const full = base64(0.7);
  if (full.length <= maxBase64Length) return full;
  const compressed = base64(0.5);
  if (compressed.length <= maxBase64Length) return compressed;
  throw new PhotoError('Photo is too large — try a smaller image.');
}

async function decodePhoto(file: File) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { image: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Some browsers support more formats through HTMLImageElement.
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new PhotoError(unreadablePhoto);
  }
}

export async function resizeImage(file: File): Promise<string> {
  if (!isImageFile(file)) throw new PhotoError('Choose an image file.');
  const { image, width, height, release } = await decodePhoto(file);
  try {
    const scale = Math.min(1, 1024 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new PhotoError('This browser could not resize the photo.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return encodePhoto((quality) => canvas.toDataURL('image/jpeg', quality));
  } finally {
    release();
  }
}
