// Convert transparent Cycles renders to the bounded, local dashboard assets.
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { access } from 'node:fs/promises';

const takes = process.argv.slice(2);
if (takes.length !== 3 || takes.some((n) => !/^\d+$/.test(n))) {
  throw new Error('Provide the chip, memory and network take numbers, e.g. 01 01 01');
}
const models = ['chip', 'memory', 'network'];
const inputs = models.map(
  (name, i) =>
    new URL('../../output/instruments/' + name + '-' + takes[i] + '.png', import.meta.url),
);
await Promise.all(inputs.map((file) => access(file)));
for (const [i, name] of models.entries()) {
  await sharp(fileURLToPath(inputs[i]))
    .resize(i ? 432 : 480)
    .webp({ quality: i ? 89 : 90, effort: 6 })
    .toFile(fileURLToPath(new URL('../../web/' + name + '.webp', import.meta.url)));
}
