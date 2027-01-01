/** One fault as `npm run roads -- --json` writes it */
interface Fault { kind: string; x: number; y: number; score: number; size: number; long: number; away: number; seen: number; north: string; south: string }
interface Change extends Omit<Fault, 'seen'> { from: number; to: number; what: string[]; most: number; grew: number; seen: boolean }
export function changes(before: { faults: Fault[] }[], after: { faults: Fault[] }[]): { better: Change[]; worse: Change[] };
export function elsewhere(test: string, region: string, networks: Record<string, { name?: string; stations: { name: string }[] }>): boolean;
