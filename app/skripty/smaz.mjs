// Smaže složku (pro e2e testy, multiplatformně).
import fs from 'node:fs';
for (const p of process.argv.slice(2)) fs.rmSync(p, { recursive: true, force: true });
