'use client';

import {
  Smartphone,
  Camera,
  Car,
  Music,
  Dumbbell,
  PartyPopper,
  Sofa,
  Wrench,
  Gamepad2,
  BookOpen,
  Shirt,
  Video,
  Laptop,
} from 'lucide-react';

/** Maps the icon string stored in constants to a lucide-react component. */
const iconMap = {
  Smartphone,
  Camera,
  Car,
  Music,
  Dumbbell,
  PartyPopper,
  Sofa,
  Wrench,
  Gamepad2,
  BookOpen,
  Shirt,
  Video,
  Laptop,
};

export default function CategoryIcon({ name, ...props }) {
  const Icon = iconMap[name];
  if (!Icon) return null;
  return <Icon {...props} />;
}
