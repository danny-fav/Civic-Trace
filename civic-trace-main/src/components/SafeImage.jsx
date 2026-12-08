import { useState } from 'react';
import { ImageOff } from 'lucide-react';

export function SafeImage({ src, alt, className = '', fallbackLabel = 'Evidence photo' }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#E2E8F0]/60 dark:bg-[#30414D]/50 text-[#64748B] dark:text-[#A6B4BF] p-4 text-center ${className}`}
        role="img"
        aria-label={alt || fallbackLabel}
      >
        <ImageOff className="w-6 h-6 mb-1.5 opacity-70" aria-hidden="true" />
        <span className="text-xs font-medium">{fallbackLabel}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
