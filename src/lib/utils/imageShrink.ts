/**
 * Phone photos are often 5–12 MB — over the server's ~4.5 MB request limit
 * and slow to send on mobile data. Re-encode to a JPEG no larger than
 * `maxEdge` pixels on its longest side; printed text stays readable. PDFs
 * and small images pass through untouched.
 */
export async function shrinkImage(file: File | Blob, maxEdge = 2000, quality = 0.85): Promise<Blob> {
  if (file.type === 'application/pdf') return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    throw new Error(
      file.type.includes('heic') || file.type.includes('heif')
        ? 'This browser cannot read HEIC photos. Take a screenshot of it, or switch the camera to JPG.'
        : 'That image could not be read. Try a JPG or PNG.',
    );
  }
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 1.5 * 1024 * 1024 && (file.type === 'image/jpeg' || file.type === 'image/png')) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not prepare the image.'))), 'image/jpeg', quality),
  );
}
