// Immo Jan Stas (Zabun site).
import { readZabunSite } from '../zabun.mjs';
export default (ctx) => readZabunSite({ ...ctx, name: 'janstas', base: 'https://immojanstas.be', listPath: '/nl/kopen', agency: 'Immo Jan Stas' });
