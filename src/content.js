// Metric definitions, explanations and reference-range logic for the card.
export const METRICS = [
  { key: 'weight', side: 'L', label: 'Weight', unit: 'kg', latin: 'Pondus corporis',
    def: 'Total mass of the body: bones, muscle, fat, water and organs.',
    how: 'Load cells under the platform measure force, which the scale converts to kilograms.',
    why: 'Weight cannot separate fat from muscle. Treat it as a trend and read it next to body fat and muscle mass. The healthy band comes from a BMI of 18.5 to 24.9 at your height.',
    tips: ['Weigh at the same time each day, ideally after waking.', 'Judge the 7-day average, not a single reading.'] },
  { key: 'bmi', side: 'L', label: 'BMI', unit: '', latin: 'Index massae corporis', formula: 'BMI = kg / m²',
    def: 'Weight in kilograms divided by height in metres squared.',
    how: 'Calculated from the weight on the scale and the height saved in bodymiscale.',
    why: 'A quick screening number for population health risk. It ignores body composition, so a muscular person can score high while being lean.',
    tips: ['Read it together with body fat and waist size.', 'Adults: healthy is 18.5 to 24.9. From age 65 the card uses 23 to 28, because a little extra weight protects older people.'] },
  { key: 'water', side: 'L', label: 'Body water', unit: '%', latin: 'Aqua corporis',
    def: 'Percentage of body mass that is water. Muscle is about 75% water, fat only about 10%.',
    how: 'Estimated by bioimpedance: a tiny current passes more easily through water-rich tissue.',
    why: 'Low values suggest dehydration or a higher fat share. Readings swing with meals, sweat and alcohol.',
    tips: ['Drink steadily through the day.', 'Compare readings taken under the same conditions.'] },
  { key: 'body_fat', side: 'L', label: 'Body fat', unit: '%', latin: 'Tela adiposa',
    def: 'Fat mass as a percentage of total body weight, including essential fat.',
    how: 'Impedance is combined with weight, height, age and sex in a regression formula.',
    why: 'Excess fat, especially around the waist, raises the risk of diabetes and heart disease. Too little disturbs hormones and immunity. Healthy ranges depend on age and sex.',
    tips: ['Combine resistance training with a modest calorie deficit.', 'Expect a few points of error and follow the trend.'] },
  { key: 'visceral_fat', side: 'L', label: 'Visceral fat', unit: '', latin: 'Adeps visceralis',
    def: 'Fat packed around the abdominal organs rather than under the skin.',
    how: 'Estimated from weight, height, age and impedance. Bodymiscale scores it from 1 upward.',
    why: 'It is metabolically active and linked to insulin resistance and fatty liver. It is often the first fat to drop when you start exercising.',
    tips: ['Walk daily and add two strength sessions a week.', 'Cut sugary drinks and alcohol and sleep 7 to 9 hours.'] },
  { key: 'metabolic_age', side: 'R', label: 'Metabolic age', unit: 'yrs', latin: 'Aetas metabolica',
    def: 'Your resting metabolic rate expressed as the age of an average person who burns the same calories.',
    how: 'Your BMR is compared with population averages by age.',
    why: 'Below your real age means a faster than average metabolism, usually from more muscle.',
    tips: ['Build muscle: it raises resting energy use.', 'Avoid crash diets, which lower BMR.'] },
  { key: 'protein', side: 'R', label: 'Protein', unit: '%', latin: 'Proteinum',
    def: 'Protein as a share of body weight, found mostly in muscle and organs.',
    how: 'Modelled from impedance together with weight and body-water estimates.',
    why: 'Low protein usually tracks low muscle mass and slower recovery.',
    tips: ['Include protein at every meal.', 'Pair intake with resistance training.'] },
  { key: 'basal_metabolism', side: 'R', label: 'Basal metabolism', unit: 'kcal', latin: 'Metabolismus basalis', formula: 'Maintenance kcal = BMR × 1.2 to 1.7',
    def: 'Calories your body burns at complete rest to keep the organs working, per day.',
    how: 'Computed from weight, height, age and sex.',
    why: 'It makes up 60 to 70% of daily energy use. Multiply by an activity factor of 1.2 to 1.7 for maintenance calories.',
    tips: ['Eat at least your BMR on most days.', 'Muscle and sleep both support it.'] },
  { key: 'muscle_mass', side: 'R', label: 'Muscle mass', unit: 'kg', latin: 'Massa muscularis',
    def: 'Weight of skeletal muscle in the arms, legs and trunk.',
    how: 'Derived from impedance with lean-mass equations.',
    why: 'Muscle protects joints, steadies blood sugar and drives resting metabolism. Falling muscle at a steady weight means fat is replacing it.',
    tips: ['Train each muscle group twice a week.', 'Prioritise sleep and protein for recovery.'] },
  { key: 'bone_mass', side: 'R', label: 'Bone mass', unit: 'kg', latin: 'Massa ossea',
    def: 'Estimated mineral mass of the skeleton in kilograms.',
    how: 'A statistical estimate from weight and impedance, not a density scan.',
    why: 'It changes very slowly. For real bone health, a DEXA scan is the reference test.',
    tips: ['Weight-bearing exercise, calcium and vitamin D support bone.', 'Do not over-read small changes.'] },
];

const FAT = [
  [0, 12, [12, 21, 30, 34], [7, 16, 25, 30]], [12, 14, [15, 24, 33, 37], [7, 16, 25, 30]],
  [14, 16, [18, 27, 36, 40], [7, 16, 25, 30]], [16, 18, [20, 28, 37, 41], [7, 16, 25, 30]],
  [18, 40, [21, 28, 35, 40], [11, 17, 22, 27]], [40, 60, [22, 29, 36, 41], [12, 18, 23, 28]],
  [60, 101, [23, 30, 37, 42], [14, 20, 25, 30]],
];
const MUSCLE = [[170, 160, [36.5, 42.6], [49.4, 59.5]], [160, 150, [32.9, 37.6], [44, 52.5]], [0, 0, [29.1, 34.8], [38.5, 46.6]]];

const S = (to, tone, label) => ({ to, tone, label });

// c = { height (cm), age, female, weight, score }
export function bandsFor(key, c) {
  const h = c.height / 100, h2 = h * h;
  switch (key) {
    case 'weight': { const old = c.age >= 65, lo = old ? 23 : 18.5, hi = old ? 28 : 24.9; return { min: Math.round(lo * h2 * .72), max: Math.round(35 * h2 * 1.3), segs: [S(lo * h2, 'warn', 'Low'), S(hi * h2, 'ok', 'Healthy'), S((hi + 5) * h2, 'warn', 'High'), S(35 * h2 * 1.3, 'bad', 'Very high')] }; }
    case 'bmi': { const old = c.age >= 65, lo = old ? 23 : 18.5, hi = old ? 28 : 24.9; return { min: 14, max: 42, segs: [S(lo, 'warn', 'Underweight'), S(hi, 'ok', 'Healthy'), S(hi + 5, 'warn', 'Overweight'), S(42, 'bad', 'Obese')] }; }
    case 'water': { const d = c.age >= 65 ? 4 : 0, lo = (c.female ? 45 : 50) - d, hi = (c.female ? 60 : 65) - d; return { min: 35, max: 75, segs: [S(lo, 'warn', 'Low'), S(hi, 'ok', 'Healthy'), S(75, 'warn', 'High')] }; }
    case 'body_fat': {
      const row = FAT.find(r => c.age >= r[0] && c.age < r[1]) || FAT[FAT.length - 1], t = c.female ? row[2] : row[3];
      return { min: 3, max: 45, segs: [S(t[0], 'warn', 'Very low'), S(t[1], 'ok', 'Low'), S(t[2], 'ok', 'Normal'), S(t[3], 'warn', 'High'), S(45, 'bad', 'Very high')] };
    }
    case 'visceral_fat': return { min: 1, max: 20, segs: [S(9, 'ok', 'Healthy'), S(14, 'warn', 'High'), S(20, 'bad', 'Very high')] };
    case 'metabolic_age': return { min: 18, max: Math.max(65, c.age + 25), segs: [S(c.age, 'ok', 'Younger or equal'), S(c.age + 7, 'warn', 'Older'), S(Math.max(65, c.age + 25), 'bad', 'Much older')] };
    case 'protein': return { min: 8, max: 26, segs: [S(16, 'warn', 'Low'), S(20, 'ok', 'Normal'), S(26, 'warn', 'High')] };
    case 'basal_metabolism': {
      const exp = 10 * c.weight + 6.25 * c.height - 5 * c.age + (c.female ? -161 : 5);
      return { min: 900, max: 3000, segs: [S(exp * .92, 'warn', 'Low'), S(exp * 1.12, 'ok', 'Expected'), S(3000, 'warn', 'High')] };
    }
    case 'muscle_mass': {
      const row = MUSCLE.find(r => c.height >= (c.female ? r[1] : r[0])) || MUSCLE[2], t = c.female ? row[2] : row[3];
      return { min: Math.round(t[0] * .6), max: Math.round(t[1] * 1.4), segs: [S(t[0], 'warn', 'Low'), S(t[1], 'ok', 'Normal'), S(Math.round(t[1] * 1.4), 'ok', 'Good')] };
    }
    case 'bone_mass': {
      const w = c.weight, e = c.female ? (w < 45 ? 1.8 : w < 60 ? 2.2 : 2.5) : (w < 60 ? 2.5 : w < 75 ? 2.9 : 3.2);
      return { min: 1.5, max: 5, segs: [S(e - .3, 'warn', 'Low'), S(e + .7, 'ok', 'Normal'), S(5, 'warn', 'High')] };
    }
    case 'body_score': return { min: 0, max: 100, segs: [S(50, 'bad', 'Poor'), S(70, 'warn', 'Fair'), S(85, 'ok', 'Good'), S(100, 'ok', 'Excellent')] };
  }
  return null;
}

export function statusOf(bands, v) {
  for (const s of bands.segs) if (v <= s.to) return s;
  return bands.segs[bands.segs.length - 1];
}
