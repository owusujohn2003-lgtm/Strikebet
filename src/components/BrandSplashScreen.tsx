import { useEffect, useRef, useState } from 'react';
import { STRIKEBET_LOGO_URL } from '../lib/brand';

interface BrandSplashScreenProps {
  durationMs?: number;
  onComplete: () => void;
}

export function BrandSplashScreen({
  durationMs = 3000,
  onComplete,
}: BrandSplashScreenProps) {
  const [logoReady, setLogoReady] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  // Hand off seamlessly from the static HTML boot splash once React mounts
  useEffect(() => {
    const bootEl = document.getElementById('strikebet-boot-splash');
    if (bootEl) {
      bootEl.remove();
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // If the browser already cached/decoded the logo image, start the 3s timer immediately
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setLogoReady(true);
    }

    // Safety fallback so a slow network never stalls the splash indefinitely
    const readyFallback = window.setTimeout(() => {
      setLogoReady(true);
    }, 1200);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.clearTimeout(readyFallback);
    };
  }, []);

  // Run the exact 3-second display window once the logo is visible, then fade out smoothly
  useEffect(() => {
    if (!logoReady) return;

    const fadeTimer = window.setTimeout(() => {
      setFadingOut(true);
    }, durationMs);

    const doneTimer = window.setTimeout(() => {
      onCompleteRef.current();
    }, durationMs + 350);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [logoReady, durationMs]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading STRIKEBET"
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-[#07080B] px-6 transition-opacity duration-[350ms] ${
        fadingOut ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {/* Subtle crimson ambient backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-80 w-80 rounded-full bg-[radial-gradient(circle,rgba(228,24,39,0.28)_0%,rgba(228,24,39,0.08)_45%,rgba(7,8,11,0)_75%)] blur-2xl"
      />

      {/* Official STRIKEBET Logo */}
      <div className="relative flex flex-col items-center">
        <div className="relative overflow-hidden rounded-3xl border border-red-600/40 bg-[#0D0F14] shadow-[0_0_55px_rgba(228,24,39,0.32)] animate-splash-pop">
          <img
            ref={imgRef}
            src={STRIKEBET_LOGO_URL}
            alt="STRIKEBET Official Logo"
            referrerPolicy="no-referrer"
            fetchPriority="high"
            decoding="sync"
            onLoad={() => setLogoReady(true)}
            onError={() => setLogoReady(true)}
            className="h-56 w-56 object-cover sm:h-64 sm:w-64"
          />
        </div>

        {/* Synchronized 3-second loading bar */}
        <div className="mt-7 h-1.5 w-48 overflow-hidden rounded-full bg-white/10 sm:w-56">
          <div
            className={`h-full w-full rounded-full bg-gradient-to-r from-[#E41827] via-[#FF3B48] to-white ${
              logoReady ? 'animate-splash-progress' : 'scale-x-0'
            }`}
          />
        </div>

        <p className="mt-3 text-xs font-medium tracking-wide text-neutral-400">
          Loading Strikebet...
        </p>
      </div>
    </div>
  );
}
