export type SavedVehicleQuote = {
  id: string;
  reference: string;
  dealership: string;
  createdAt: string;
  vehicle: { year?: number; make: string; model: string; stockNumber: string; priceCents: number };
  balanceCents: number;
  linked: boolean;
  photoCounts: { trade: number; deposit: number };
};

const currency = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });
export const quoteMoney = (cents: number) => currency.format(cents / 100);
export const quotePdfUrl = (id: string, download = false) => `/api/quotes/${encodeURIComponent(id)}/pdf${download ? '?download=true' : ''}`;

export function quoteCents(amount: string): number {
  const value = amount.trim();
  if (!value) return 0;
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) throw new Error('Enter amounts in AUD with up to two decimal places.');
  const [whole, fractional = ''] = value.split('.');
  return Number(whole) * 100 + Number(fractional.padEnd(2, '0'));
}

export async function prepareQuotePhoto(file: File, maxInputMb = 12): Promise<string> {
  if (!file.type.startsWith('image/') || file.size > maxInputMb * 1024 * 1024) throw new Error(`Choose a photo under ${maxInputMb} MB.`);
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error('This photo could not be opened. Try a JPEG or PNG.'); });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot prepare quote photos.');
    for (const size of [1280, 960, 640]) {
      const scale = Math.min(1, size / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = 'white';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL('image/jpeg', 0.78).split(',')[1];
      if (photo && photo.length <= Math.floor(256 * 1024 / 3) * 4) return photo;
    }
    throw new Error('This photo is too large. Choose a smaller image.');
  } finally { URL.revokeObjectURL(url); }
}
