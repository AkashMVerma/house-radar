// BOND immo (formerly Verimass).
import { readFwSite } from '../fwsite.mjs';
export default (ctx) =>
  readFwSite({ ...ctx, name: 'bondimmo', base: 'https://www.bondimmo.be', lists: ['/nl/te-koop/woningen', '/nl/te-koop/appartementen'], agency: 'BOND immo' });
