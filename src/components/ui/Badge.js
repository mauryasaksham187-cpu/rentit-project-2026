const variants = {
  default: 'bg-[#FAF2EC] text-[#5C4D44] border border-[#F4DDD0]',
  forest: 'bg-[#FDF2EC] text-[#A44C34] border border-[#F8DFD2]', // mapped to peach
  peach: 'bg-[#FDF2EC] text-[#A44C34] border border-[#F8DFD2]',
  skin: 'bg-[#F4DDD0] text-[#7A4B3A] border border-[#DEB8A0]',
  amber: 'bg-amber-50 text-amber-900 border border-amber-200/60',
  verified: 'bg-emerald-50 text-emerald-900 border border-emerald-200/80',
  dark: 'bg-[#231C18] text-white',
  white: 'bg-white/90 text-[#231C18] backdrop-blur-md border border-white/80 shadow-2xs',
};

/**
 * Reusable badge pill with soft peach and skin tone variants.
 */
export default function Badge({
  children,
  variant = 'default',
  className = '',
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold tracking-tight ${
        variants[variant] || variants.default
      } ${className}`}
    >
      {children}
    </span>
  );
}
