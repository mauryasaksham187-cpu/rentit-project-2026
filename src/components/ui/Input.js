'use client';

import { forwardRef } from 'react';

/**
 * Text input with peach focus ring and warm skin-tone border styling.
 */
const Input = forwardRef(function Input(
  { label, error, helperText, icon: Icon, id, name, className = '', ...props },
  ref,
) {
  const inputId = id || name || (label ? `input-${label.toLowerCase().replace(/[^a-z0-9]/g, '-')}` : undefined);

  return (
    <div className="w-full">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-semibold uppercase tracking-wider text-[#5C4D44] mb-1.5 cursor-pointer"
        >
          {label}
        </label>
      )}

      <div className="relative">
        {Icon && (
          <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8A776D] pointer-events-none">
            <Icon className="w-4 h-4" />
          </div>
        )}

        <input
          ref={ref}
          id={inputId}
          name={name}
          className={`w-full ${Icon ? 'pl-10' : 'pl-4'} pr-4 py-2.5 text-sm
            border rounded-xl bg-white text-[#231C18]
            placeholder:text-[#8A776D]
            shadow-2xs transition-all duration-200
            focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 focus:border-[#E07A5F]
            ${
              error
                ? 'border-red-300 focus:ring-red-200 focus:border-red-500 bg-red-50/20'
                : 'border-[#F4DDD0] hover:border-[#DEB8A0]'
            }
            ${className}`}
          {...props}
        />
      </div>

      {error ? (
        <p className="mt-1.5 text-xs text-red-600 font-medium">{error}</p>
      ) : helperText ? (
        <p className="mt-1 text-xs text-[#8A776D]">{helperText}</p>
      ) : null}
    </div>
  );
});

export default Input;
