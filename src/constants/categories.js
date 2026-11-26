/**
 * Category definitions — icon names map to lucide-react components
 * via the CategoryIcon component (src/components/ui/CategoryIcon.js).
 */
/**
 * Core product categories for RentIt — focused on our 4 launch pillars:
 * 1. Cameras and photography equipment
 * 2. Drones and creator equipment
 * 3. Laptops and technology
 * 4. Gaming consoles and accessories
 */
export const categories = [
  {
    id: 1,
    name: 'Cameras & Photography',
    slug: 'cameras',
    icon: 'Camera',
    gradient: 'from-amber-500 to-orange-600',
    description: 'Mirrorless bodies, cinema lenses, gimbals & lighting',
    popularItems: ['Canon EOS R5', 'Sony A7 IV', '24-70mm f/2.8 GM', 'DJI RS3 Pro'],
    image: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=800&q=80',
    productCount: 32,
  },
  {
    id: 2,
    name: 'Creator Equipment',
    slug: 'creator',
    icon: 'Video',
    gradient: 'from-rose-500 to-orange-500',
    description: 'Drones, 4K action cameras, wireless mics & studio audio',
    popularItems: ['DJI Mavic 3', 'GoPro Hero 12', 'Rode Wireless Pro', 'Aputure Amaran'],
    image: 'https://images.unsplash.com/photo-1508614589041-895b88991e3e?auto=format&fit=crop&w=800&q=80',
    productCount: 28,
  },
  {
    id: 3,
    name: 'Laptops & Technology',
    slug: 'electronics',
    icon: 'Laptop',
    gradient: 'from-blue-500 to-indigo-600',
    description: 'Apple MacBooks, high-performance creator laptops & tablets',
    popularItems: ['MacBook Pro M3 Max', 'Dell XPS 15', 'iPad Pro M2', 'RTX 4080 Laptop'],
    image: 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=800&q=80',
    productCount: 45,
  },
  {
    id: 4,
    name: 'Gaming',
    slug: 'gaming',
    icon: 'Gamepad2',
    gradient: 'from-violet-500 to-purple-700',
    description: 'Next-gen consoles, VR headsets & multiplayer accessories',
    popularItems: ['PlayStation 5', 'Xbox Series X', 'Nintendo Switch OLED', 'Meta Quest 3'],
    image: 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?auto=format&fit=crop&w=800&q=80',
    productCount: 26,
  },
  {
    id: 5,
    name: 'Bikes & Vehicles',
    slug: 'vehicles',
    icon: 'Car',
    gradient: 'from-emerald-500 to-teal-600',
    description: 'Royal Enfield, premium motorcycles & weekend cars',
    popularItems: ['Classic 350', 'Himalayan 450', 'Ather 450X'],
    image: 'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=800&q=80',
    productCount: 24,
  },
  {
    id: 6,
    name: 'Audio & Music',
    slug: 'music',
    icon: 'Music',
    gradient: 'from-pink-500 to-rose-600',
    description: 'DJ controllers, studio monitors & synthesizer keyboards',
    popularItems: ['Pioneer DDJ-FLX6', 'Yamaha P-125', 'Shure SM7B'],
    image: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=800&q=80',
    productCount: 19,
  },
];
