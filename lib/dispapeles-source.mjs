import {businessDay} from './vendty-schedule.mjs';

export const DISPAPELES_SENDER = 'factura.electronica@dispapeles.com';
export const DISPAPELES_QUERY = `from:${DISPAPELES_SENDER} subject:890903858 subject:"INDUSTRIA NACIONAL DE GASEOSAS" has:attachment filename:zip`;

export function dispapelesPeriod(now = Date.now()) {
  const year = Number(businessDay(now).slice(0, 4));
  return {year, start:Date.parse(`${year}-01-01T00:00:00-05:00`), end:Date.parse(`${year + 1}-01-01T00:00:00-05:00`)};
}

export function dispapelesInvoiceNumber(payload) {
  const headers = payload?.headers ?? [];
  const from = headers.filter(row => row.name?.toLowerCase() === 'from');
  const subject = headers.filter(row => row.name?.toLowerCase() === 'subject');
  if (from.length !== 1 || subject.length !== 1) return null;
  const sender = String(from[0].value ?? '').trim();
  if (sender.toLowerCase() !== DISPAPELES_SENDER && !/^(?:"[^"\r\n]*"|[^<>,;"\r\n]*)\s*<factura\.electronica@dispapeles\.com>$/i.test(sender)) return null;
  const fields = String(subject[0].value ?? '').trim().split(';').map(value => value.trim());
  if (fields.length !== 5 || fields[0] !== '890903858' || fields[1].toUpperCase() !== 'INDUSTRIA NACIONAL DE GASEOSAS S.A.S.' || fields[3] !== '01' || fields[4].toUpperCase() !== fields[1].toUpperCase()) return null;
  return /^[A-Z]{1,10}\d{1,20}$/.test(fields[2]) ? fields[2] : null;
}

export function dispapelesZipParts(payload) {
  if (!payload || payload.mimeType === 'message/rfc822') return [];
  const own = /\.zip$/i.test(payload.filename ?? '') ? [payload.body ?? {}] : [];
  return own.concat((payload.parts ?? []).flatMap(dispapelesZipParts));
}
