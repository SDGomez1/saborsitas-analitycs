import {DISPAPELES_QUERY, dispapelesPeriod} from './dispapeles-source.mjs';

export const INVENTORY_SENDER = 'noreply@mailer.ww-api.com';
export const INVENTORY_SUBJECT = 'Sabrositas las arepas cuadradas Confirmación de pedido';
export function inventoryQuery(now = Date.now()) {
  const {start, end} = dispapelesPeriod(now);
  return `(from:${INVENTORY_SENDER} subject:"${INVENTORY_SUBJECT}") OR (${DISPAPELES_QUERY} after:${start / 1000} before:${end / 1000})`;
}

export function inventoryOrderNumber(payload) {
  const headers = payload?.headers ?? [];
  const header = name => headers.filter(item => item.name?.toLowerCase() === name);
  const from = header('from'), subject = header('subject');
  if (from.length !== 1 || subject.length !== 1) return null;
  const sender = String(from[0].value ?? '').trim();
  if (sender.toLowerCase() !== INVENTORY_SENDER && !/^(?:"[^"\r\n]*"|[^<>,;"\r\n]*)\s*<noreply@mailer\.ww-api\.com>$/i.test(sender)) return null;
  const match = String(subject[0].value ?? '').normalize('NFC').trim().match(/^Sabrositas las arepas cuadradas Confirmación de pedido n[°º]\s*(\d+)$/u);
  return match?.[1] ?? null;
}
