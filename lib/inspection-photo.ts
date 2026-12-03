import { prepareQuotePhoto } from './vehicle-quotes';

export async function prepareInspectionPhoto(file: File, angle: string) {
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error('Choose a photo up to 20 MB.');
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const isPng = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => header[index] === byte);
  const isWebp = String.fromCharCode(...header.slice(0, 4)) === 'RIFF' && String.fromCharCode(...header.slice(8, 12)) === 'WEBP';
  if (isJpeg || isPng || isWebp) {
    const [extension, type] = isJpeg ? ['jpg', 'image/jpeg'] : isPng ? ['png', 'image/png'] : ['webp', 'image/webp'];
    return new File([file], `${angle}.${extension}`, { type });
  }
  try {
    const encoded = await prepareQuotePhoto(file, 20);
    return new File([Uint8Array.from(atob(encoded), char => char.charCodeAt(0))], `${angle}.jpg`, { type: 'image/jpeg' });
  } catch {
    throw new Error('This photo format could not be opened. Choose a JPEG, PNG or WebP from your gallery.');
  }
}
