export const distance = (m: number) =>
  (m < 1000 ? `${Math.max(Math.round(m / 5) * 5, 0)} m` : `${(m / 1609.344).toFixed(1)} mi`);
