/** Site-wide constants — no secrets, safe to import anywhere. */

export const APP_NAME = 'RentIt';
export const APP_TAGLINE = "Don't Buy. Just Rent.";
export const APP_DESCRIPTION =
  "Hyperlocal peer-to-peer rental marketplace in Gurugram. Rent cameras, creator equipment, laptops, and gaming gear from trusted people around you.";

export const CONTACT = {
  email: 'hello@rentit.in',
  phone: '+91 98765 43210',
  address: 'Sector 44, Gurugram, Haryana 122003',
};

export const SOCIAL_LINKS = {
  twitter: 'https://twitter.com/rentit_in',
  instagram: 'https://instagram.com/rentit.in',
  linkedin: 'https://linkedin.com/company/rentit-in',
};

/** Price ranges used in the filter UI */
export const PRICE_RANGES = [
  { label: 'Under ₹500', min: 0, max: 500 },
  { label: '₹500 – ₹1,000', min: 500, max: 1000 },
  { label: '₹1,000 – ₹2,500', min: 1000, max: 2500 },
  { label: '₹2,500 – ₹5,000', min: 2500, max: 5000 },
  { label: '₹5,000+', min: 5000, max: Infinity },
];

/** Sort options for the product listing page */
export const SORT_OPTIONS = [
  { label: 'Recommended', value: 'recommended' },
  { label: 'Price: Low → High', value: 'price-asc' },
  { label: 'Price: High → Low', value: 'price-desc' },
  { label: 'Highest Rated', value: 'rating' },
  { label: 'Most Reviewed', value: 'reviews' },
];

/** Product condition labels */
export const CONDITIONS = ['Like New', 'Good', 'Fair'];

/** Verified neighborhoods in Gurugram NCR for location-based search */
export const GURUGRAM_NEIGHBORHOODS = [
  'All Gurugram',
  'Sector 29',
  'Cyber City',
  'Golf Course Road',
  'DLF Phase 2',
  'DLF Phase 3',
  'DLF Phase 5',
  'DLF Phase 1-5',
  'Sector 44',
  'Sector 56',
  'Sushant Lok',
  'MG Road',
  'Sohna Road',
];

/**
 * Intelligent location matching helper that compares product location fields
 * against user-selected neighborhoods (handles exact, partial & composite DLF/Sector matching).
 */
export function matchesLocation(productLoc, selectedLoc) {
  if (!selectedLoc || selectedLoc === 'All Gurugram' || selectedLoc.trim() === '') {
    return true;
  }
  if (!productLoc) return false;

  const area = (productLoc.area || '').toLowerCase().trim();
  const city = (productLoc.city || '').toLowerCase().trim();
  const target = selectedLoc.toLowerCase().trim();

  if (target === 'all gurugram' || target === '') return true;

  // Direct exact or contains match
  if (area === target || area.includes(target) || target.includes(area)) return true;
  if (city.includes(target) || target.includes(city)) return true;

  // Handle composite DLF Phase matching
  if (target.includes('dlf') && area.includes('dlf')) {
    const targetPhase = target.match(/phase\s*(\d+)/);
    const areaPhase = area.match(/phase\s*(\d+)/);
    if (!targetPhase || target.includes('1-5') || target.includes('all')) return true;
    if (areaPhase && targetPhase[1] === areaPhase[1]) return true;
  }

  // Handle composite sector labels
  if (target.includes('sector 44') && area.includes('sector 44')) return true;
  if (target.includes('sector 56') && area.includes('sector 56')) return true;
  if (target.includes('golf course') && area.includes('golf course')) return true;
  if (target.includes('sushant lok') && area.includes('sushant lok')) return true;

  return false;
}

