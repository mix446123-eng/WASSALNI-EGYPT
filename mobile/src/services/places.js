// Real-world place discovery from OpenStreetMap via Overpass API.
// These are public map listings, not confirmed Wassalni merchant partners.
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

export async function findNearbyPlaces(latitude, longitude, radius = 12000) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error('موقعك غير متاح حاليًا');
  }
  const query = `[out:json][timeout:25];
(
  node(around:${radius},${latitude},${longitude})[amenity~"restaurant|fast_food|cafe|pharmacy"];
  way(around:${radius},${latitude},${longitude})[amenity~"restaurant|fast_food|cafe|pharmacy"];
  relation(around:${radius},${latitude},${longitude})[amenity~"restaurant|fast_food|cafe|pharmacy"];
  node(around:${radius},${latitude},${longitude})[shop~"supermarket|convenience"];
  way(around:${radius},${latitude},${longitude})[shop~"supermarket|convenience"];
);
out center tags;`;
  let lastError;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
      });
      if (!response.ok) throw new Error('تعذر تحميل الأماكن من الخريطة');
      const data = await response.json();
      return (data.elements || []).map((item) => {
        const tags = item.tags || {};
        const point = item.center || item;
        const name = tags['name:ar'] || tags.name || tags.brand || tags.operator;
        if (!name) return null;
        const category = tags.amenity || tags.shop || 'place';
        return {
          id: String(item.id),
          name,
          category,
          address: [tags['addr:street'], tags['addr:city']].filter(Boolean).join('، '),
          latitude: point.lat,
          longitude: point.lon,
          source: 'OpenStreetMap',
        };
      }).filter(Boolean);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('تعذر الوصول إلى بيانات الأماكن');
}
