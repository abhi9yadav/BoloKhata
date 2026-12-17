import { BarChart3 } from 'lucide-react';
import { UI_LABELS } from '../i18n/labels';

export function ReportsPage({ lang = 'en', onNavigate }) {
  const t = UI_LABELS[lang]?.reports || UI_LABELS.en.reports;

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-xs sm:p-8">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
        <BarChart3 className="h-7 w-7" />
      </div>
      <span className="mt-4 inline-block rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700">
        {t.badge}
      </span>
      <h2 className="mt-3 text-xl font-semibold text-stone-900">{t.title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-stone-600">{t.description}</p>
      <p className="mx-auto mt-2 max-w-md text-xs text-stone-500">{t.honestNote}</p>

      <button
        type="button"
        onClick={() => onNavigate('home')}
        className="mt-6 inline-flex min-h-11 items-center justify-center rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
      >
        {t.goToHome}
      </button>
    </section>
  );
}
