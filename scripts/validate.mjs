import { apartment } from '../src/apartment-model.ts';
import { moods } from '../src/moods.ts'; // throws naming the first invalid mood
import { validateMeasurements } from '../src/validate-measurements.ts';

// CLI wrapper used by CI and the Vercel build: prints the judgement, fails on blocking errors only (ADR 0004).
const { errors, warnings, stats } = validateMeasurements(apartment.measurements);
console.log(JSON.stringify({ ok: errors.length === 0, errors, warnings, moods: moods.records.length, ...stats }, null, 2));
if (errors.length) process.exit(1);
