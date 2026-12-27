function toIcsDate(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcs(value: string): string {
  return value.replace(/[\\;,]/g, (char) => `\\${char}`).replace(/\n/g, '\\n');
}

export function downloadActivityIcs(input: {
  id: string;
  title: string;
  notes?: string;
  dueAt: string;
  companyName?: string;
  ownerName?: string;
}): void {
  const start = new Date(input.dueAt);
  if (!Number.isFinite(start.getTime())) return;
  const end = new Date(start.getTime() + 45 * 60_000);
  const description = [input.companyName, input.ownerName, input.notes].filter(Boolean).join('\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Updata//CRM//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${input.id}@updata`,
    `DTSTAMP:${toIcsDate(new Date())}`,
    `DTSTART:${toIcsDate(start)}`,
    `DTEND:${toIcsDate(end)}`,
    `SUMMARY:${escapeIcs(input.title)}`,
    description ? `DESCRIPTION:${escapeIcs(description)}` : '',
    `END:VEVENT`,
    'END:VCALENDAR',
  ].filter(Boolean);
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `actividad-${input.id.slice(0, 8)}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function normalizeVenezuelaPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('58')) return digits;
  if (digits.startsWith('0')) return `58${digits.slice(1)}`;
  return digits;
}

export function openWhatsAppWithTemplate(rawPhone: string, message: string): void {
  const phone = normalizeVenezuelaPhone(rawPhone);
  const text = encodeURIComponent(message.trim());
  window.open(phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`, '_blank', 'noopener,noreferrer');
}
