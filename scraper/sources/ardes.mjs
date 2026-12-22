// Ardes Immobiliën, Linden (Zabun site). Mostly new builds, which the criteria drop, but resales show up here too.
import { readZabunSite } from '../zabun.mjs';
export default (ctx) => readZabunSite({ ...ctx, name: 'ardes', base: 'https://ardes.be', agency: 'Ardes Immobiliën' });
