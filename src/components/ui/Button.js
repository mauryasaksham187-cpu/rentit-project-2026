import Link from 'next/link';

const variants = {
  primary:
    'bg-[#E07A5F] text-white hover:bg-[#CC684E] active:scale-[0.99] shadow-sm shadow-[#E07A5F]/20 transition-all duration-200',
  secondary:
    'bg-[#FAF2EC] text-[#231C18] hover:bg-[#F4DDD0] border border-[#F4DDD0] transition-all duration-200',
  outline:
    'border border-[#E07A5F] text-[#E07A5F] hover:bg-[#E07A5F] hover:text-white transition-all duration-200',
  ghost:
    'text-[#5C4D44] hover:text-[#231C18] hover:bg-[#FAF2EC] transition-all duration-200',
  white:
    'bg-white text-[#231C18] border border-[#F4DDD0] shadow-2xs hover:bg-[#FAF2EC] hover:border-[#E07A5F]/40 transition-all duration-200',
};

const sizes = {
  sm: 'px-3.5 py-1.5 text-xs font-semibold',
  md: 'px-5 py-2.5 text-sm font-semibold',
  lg: 'px-6 py-3 text-sm sm:text-base font-semibold',
  xl: 'px-8 py-3.5 text-base font-semibold',
};

/**
 * Reusable pill button in warm peach and natural skin-tone styling.
 */
export default function Button({
  children,
  variant = 'primary',
  size = 'md',
  href,
  className = '',
  disabled = false,
  ...props
}) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-full cursor-pointer ' +
    'select-none transition-all duration-200 ' +
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E07A5F]/40 ' +
    'disabled:opacity-50 disabled:cursor-not-allowed';

  const classes = `${base} ${variants[variant] || variants.primary} ${sizes[size] || sizes.md} ${className}`;

  if (href && !disabled) {
    return (
      <Link href={href} className={classes} {...props}>
        {children}
      </Link>
    );
  }

  return (
    <button className={classes} disabled={disabled} {...props}>
      {children}
    </button>
  );
}
