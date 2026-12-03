export function displayCustomerPhone(raw: string | null | undefined): string {
  const number = raw?.trim() ?? '';
  const compact = number.replace(/[\s().-]/g, '');
  const mobile = /^(?:0|(?:\+?61|0061)0?)(4\d{8})$/.exec(compact);
  return mobile ? `0${mobile[1]}` : number;
}
