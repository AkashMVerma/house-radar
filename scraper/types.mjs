// Map an agency's property-type word to house / apartment / other.
export function typeOf(word) {
  const w = (word || '').toLowerCase();
  if (/appartement|apartment|duplex|triplex|penthouse|studio|loft|flat|gelijkvloers|dakappartement|serviceflat/.test(w)) return 'apartment';
  if (/woning|huis|house|villa|bungalow|hoeve|fermette|herenhuis|rijwoning|bel-?etage|koppelwoning|landhuis|cottage|chalet|kangoeroe/.test(w)) return 'house';
  return 'other';
}
