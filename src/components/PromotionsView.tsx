import { useEffect, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { apiFetch, formatGhs } from '../lib/api';
import type { Promotion } from '../types';

const PROMO_IMG = '/src/assets/images/promo_match_action_1797864347855.jpg';

export function PromotionsView() {
  const [promos, setPromos] = useState<Promotion[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ promotions: Promotion[] }>('/api/promotions')
      .then((res) => setPromos(res.promotions))
      .finally(() => setLoading(false));
  }, []);

  function copyCode(promo: Promotion) {
    navigator.clipboard?.writeText(promo.code).catch(() => {});
    setCopiedId(promo.id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-xl border border-neutral-200 bg-[#0A0A0C] dark:border-neutral-800">
        <img
          src={PROMO_IMG}
          alt="STRIKEBET Match Promotions"
          referrerPolicy="no-referrer"
          className="h-48 w-full object-cover object-top sm:h-56"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent" />
        <div className="absolute inset-0 flex flex-col justify-end p-6">
          <p className="text-xs font-medium text-red-400">Active Offers</p>
          <h1 className="mt-1 font-display text-3xl font-bold text-white sm:text-4xl">
            Promotions &amp; Accumulator Boosts
          </h1>
          <p className="mt-1 max-w-xl text-sm text-neutral-200">
            Terms apply · 18+ only · Promotional credits follow Ghanaian regulatory compliance rules.
          </p>
        </div>
      </section>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[1, 2].map((i) => (
            <div key={i} className="h-40 animate-pulse rounded-xl bg-neutral-200 dark:bg-[#121216]" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {promos.map((promo) => (
            <article
              key={promo.id}
              className="flex flex-col justify-between rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]"
            >
              <div>
                <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                  <span className="font-semibold text-red-600 dark:text-red-500">{promo.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>Min stake {formatGhs(promo.minStakeGhs)}</span>
                  <span aria-hidden="true">·</span>
                  <span>Ends {new Date(promo.endsAt).toLocaleDateString()}</span>
                </div>
                <h2 className="mt-2 font-display text-2xl font-bold text-neutral-900 dark:text-white">
                  {promo.title}
                </h2>
                <p className="mt-1 text-sm font-medium text-neutral-700 dark:text-neutral-300">
                  {promo.subtitle}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {promo.description}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-neutral-200 pt-3.5 dark:border-neutral-800">
                <div className="text-xs text-neutral-500 dark:text-neutral-400">
                  Promo code:{' '}
                  <span className="font-mono font-bold text-neutral-900 dark:text-white">
                    {promo.code}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => copyCode(promo)}
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
                >
                  {copiedId === promo.id ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Code
                    </>
                  )}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
