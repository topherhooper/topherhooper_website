// Draws the land for the full tree's map page and writes site/family/land.js.
//
// The site has no build and no map library, so the outlines are projected here, once, into plain
// SVG paths in a 1000 by 800 box, one set per view. The page (more.js) places its dots with the
// same projection, from the numbers written beside each path.
//
// Run it in a scratch folder that has the four packages, then copy the result in:
//   npm i d3-geo@3 topojson-client@3 world-atlas@2 us-atlas@3
//   node <repo>/scripts/family-land.mjs <repo>/site/family/land.js
// The outlines are public domain: Natural Earth (world-atlas) and the US Census (us-atlas).
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const need = createRequire(resolve('x.js'));
const { geoMercator, geoNaturalEarth1, geoPath } = need('d3-geo');
const { feature, mesh } = need('topojson-client');
const json = (name) => JSON.parse(readFileSync(need.resolve(name), 'utf8'));

const W = 1000;
const H = 800;
const coarse = json('world-atlas/land-110m.json');
const fine = json('world-atlas/land-50m.json');
const us = json('us-atlas/states-10m.json');
const world = feature(coarse, coarse.objects.land);
const land = feature(fine, fine.objects.land);
const borders = mesh(us, us.objects.states);
// Oʻahu is too small for either set, so its shore is traced by hand.
const OAHU = { type: 'MultiPolygon', coordinates: [[[[-158.2792,21.5786],[-158.1248,21.5864],[-158.0782,21.6285],[-158.0638,21.6585],[-158.0172,21.6998],[-157.9669,21.7127],[-157.9454,21.6895],[-157.9238,21.6293],[-157.8521,21.5572],[-157.8377,21.5125],[-157.8521,21.4996],[-157.8413,21.4592],[-157.7767,21.412],[-157.7659,21.461],[-157.7228,21.4592],[-157.7372,21.4043],[-157.7085,21.3836],[-157.7121,21.3587],[-157.6511,21.2986],[-157.6941,21.2668],[-157.7336,21.2823],[-157.809,21.2574],[-157.8305,21.2797],[-157.8915,21.3063],[-157.9813,21.3158],[-158.089,21.2986],[-158.1141,21.302],[-158.1392,21.3742],[-158.1787,21.4034],[-158.1823,21.43],[-158.2325,21.4876],[-158.2325,21.54],[-158.2792,21.5786]]]] };

// name, the corners to fit (longitude, latitude), what to draw
const VIEWS = [
  ['World', null, world],
  ['Eastern US', [[-92, 31.2], [-74.5, 42]], land, borders],
  ['Virginia and Carolina', [[-81, 34.6], [-75.4, 38.6]], land, borders],
  ['Tennessee and Alabama', [[-89.5, 32.6], [-84.8, 38]], land, borders],
  ['West Coast', [[-124, 32.5], [-112, 49]], land, borders],
  ['Europe', [[-9, 45.5], [16, 62.8]], land],
  ['Oʻahu', [[-158.35, 21.2], [-157.6, 21.75]], OAHU],
];

const out = VIEWS.map(([name, corners, shape, lines]) => {
  const p = corners
    ? geoMercator().fitExtent([[30, 30], [W - 30, H - 30]], { type: 'MultiPoint', coordinates: corners })
    : geoNaturalEarth1().rotate([110, 0]).fitExtent([[50, 40], [W - 70, H - 40]], { type: 'MultiPoint', coordinates: [[112, 22], [12, 50], [-110, 12], [-110, 66]] });
  p.clipExtent([[-5, -5], [W + 5, H + 5]]);
  const path = geoPath(p).digits(0);
  const [tx, ty] = p.translate();
  return { name, flat: !corners, k: +p.scale().toFixed(3), tx: +tx.toFixed(2), ty: +ty.toFixed(2), land: path(shape) ?? '', lines: lines ? path(lines) ?? '' : '' };
});

const file = resolve(process.argv[2]);
writeFileSync(
  file,
  `// The land for the full tree's map page, drawn in a ${W} by ${H} box. Made by scripts/family-land.mjs:
// change that and run it again; do not edit this by hand. Outlines: Natural Earth and the US Census.
export const SIZE = [${W}, ${H}];
export const VIEWS = ${JSON.stringify(out, null, 1)};
`,
);
console.log(file, out.map((v) => `${v.name} ${Math.round((v.land.length + v.lines.length) / 1024)} KB`).join(', '));
