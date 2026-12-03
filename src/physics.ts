// Microphysics of the particles: which crystal grows at which temperature, how fast it falls,
// and the lognormal size distribution.

export type Habit = 'plate' | 'needle' | 'column' | 'sectored' | 'dendrite' | 'drop';

export interface HabitInfo {
  habit: Habit;
  label: string;
  // Terminal fall speed v = a * D^b, D in mm, v in m/s.
  a: number;
  b: number;
  source: string;
}

// Crystal habit as a function of growth temperature, after the Nakaya / Magono-Lee diagram
// (Magono and Lee 1966; Libbrecht 2005). Above +1 °C the flakes have melted into rain.
export function habitAt(tempC: number): HabitInfo {
  if (tempC > 1) {
    return { habit: 'drop', label: 'rain drops', a: 0, b: 0, source: 'Atlas et al. (1973)' };
  }
  // Locatelli and Hobbs (1974) power laws, the closest observed type for each habit.
  const planes = { a: 0.82, b: 0.12, source: 'Locatelli & Hobbs (1974), side planes' };
  const columns = { a: 0.69, b: 0.41, source: 'Locatelli & Hobbs (1974), columns/bullets' };
  const dendrites = { a: 0.8, b: 0.16, source: 'Locatelli & Hobbs (1974), dendrites' };
  if (tempC > -4) return { habit: 'plate', label: 'thin hexagonal plates', ...planes };
  if (tempC > -6) return { habit: 'needle', label: 'needles', ...columns };
  if (tempC > -10) return { habit: 'column', label: 'hollow columns', ...columns };
  if (tempC > -12) return { habit: 'sectored', label: 'sectored plates', ...planes };
  if (tempC > -16) return { habit: 'dendrite', label: 'stellar dendrites', ...dendrites };
  if (tempC > -22) return { habit: 'sectored', label: 'sectored plates', ...planes };
  return { habit: 'column', label: 'columns', ...columns };
}

// Terminal fall speed in m/s for a particle of diameter d (mm).
export function fallSpeed(info: HabitInfo, d: number): number {
  if (info.habit === 'drop') return Math.max(0, 9.65 - 10.3 * Math.exp(-0.6 * d));
  return info.a * Math.pow(d, info.b);
}

// Axis ratio (height / width) of a falling rain drop, Pruppacher and Beard (1970).
export function dropAxisRatio(d: number): number {
  return Math.min(1, Math.max(0.55, 1.03 - 0.062 * d));
}

// Largest size drawn: big drops break up, flakes stay below a couple of centimetres.
export function maxDiameter(habit: Habit): number {
  return habit === 'drop' ? 6 : 15;
}

// Standard normal deviate (Box-Muller).
function gauss(): number {
  const u = 1 - Math.random();
  const v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// Lognormal diameter: ln D ~ N(ln median, sigma²).
export function lognormal(median: number, sigma: number, max: number): number {
  for (;;) {
    const d = median * Math.exp(sigma * gauss());
    if (d >= 0.05 && d <= max) return d;
  }
}
