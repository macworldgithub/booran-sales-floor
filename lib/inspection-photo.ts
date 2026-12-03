import { prepareQuotePhoto } from './vehicle-quotes';

export async function prepareInspectionPhoto(file: File, angle: string) {
  const header = new Uint8Array(await file.slice(0, 3).arrayBuffer());
  const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const name = `${angle}.jpg`;
  if (isJpeg && file.size <= 2 * 1024 * 1024) return new File([file], name, { type: 'image/jpeg' });
  const source = isJpeg ? new File([file], name, { type: 'image/jpeg' }) : file;
  const encoded = await prepareQuotePhoto(source, 32);
  return new File([Uint8Array.from(atob(encoded), char => char.charCodeAt(0))], name, { type: 'image/jpeg' });
}
