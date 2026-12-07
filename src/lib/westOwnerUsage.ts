type OwnerDay = { day: string; users: number; study: number; music: number; downloads: number };

export function westOwnerUsageWindow(rows: readonly OwnerDay[], period: number, now = new Date()): OwnerDay[] {
  const byDay = new Map(rows.map(row => [row.day, row]));
  return Array.from({ length: period }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - period + index + 1);
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return byDay.get(day) ?? { day, users: 0, study: 0, music: 0, downloads: 0 };
  });
}
