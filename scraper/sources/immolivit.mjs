// Immo Liv'it.
import { readFwSite } from '../fwsite.mjs';
export default (ctx) =>
  readFwSite({ ...ctx, name: 'immolivit', base: 'https://www.immolivit.be', lists: ['/nl/te-koop'], agency: "Immo Liv'it" });
