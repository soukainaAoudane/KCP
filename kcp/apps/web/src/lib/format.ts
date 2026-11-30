const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
const dateTimeFormat = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export const fmtDate = (value: string | Date | null | undefined): string =>
  value ? dateFormat.format(new Date(value)) : '—';
export const fmtDateTime = (value: string | Date | null | undefined): string =>
  value ? dateTimeFormat.format(new Date(value)) : '—';
export const toInputDate = (value: string | Date | null | undefined): string =>
  value ? new Date(value).toISOString().slice(0, 10) : '';

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export function daysFromNow(value: string | Date): number {
  return Math.ceil((new Date(value).getTime() - Date.now()) / 86_400_000);
}
