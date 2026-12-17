import { History } from 'lucide-react';

const MOVEMENT_BADGES = {
  INITIAL_STOCK: 'bg-sky-100 text-sky-800',
  RESTOCK: 'bg-emerald-100 text-emerald-800',
  ADJUSTMENT: 'bg-amber-100 text-amber-800',
  SALE: 'bg-stone-200 text-stone-800',
  DAMAGED: 'bg-red-100 text-red-800',
  ORDER_EDIT: 'bg-indigo-100 text-indigo-800',
  ORDER_CANCEL: 'bg-rose-100 text-rose-800',
};

export function StockMovementsPanel({ movements }) {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between border-b border-stone-100 pb-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-stone-600" />
          <h3 className="text-base font-semibold text-stone-900">Recent Stock Movements</h3>
        </div>
        <span className="text-xs text-stone-500">Latest {movements.length} records</span>
      </div>

      {movements.length === 0 ? (
        <p className="py-6 text-center text-sm text-stone-500">
          No stock movements recorded yet. Movements appear automatically when packaged items are
          added, adjusted, or restocked.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-stone-100 text-xs font-medium uppercase tracking-wide text-stone-500">
                <th className="py-2 pr-3">Product</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Change</th>
                <th className="py-2 pr-3">Reason</th>
                <th className="py-2 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {movements.map((move) => {
                const badgeStyle =
                  MOVEMENT_BADGES[move.movementType] || 'bg-stone-100 text-stone-700';
                const formattedChange =
                  move.quantityChange > 0 ? `+${move.quantityChange}` : String(move.quantityChange);

                return (
                  <tr key={move.id} className="text-stone-700">
                    <td className="py-2.5 pr-3 font-medium text-stone-900">
                      {move.product?.name || `Product #${move.productId}`}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${badgeStyle}`}
                      >
                        {move.movementType}
                      </span>
                    </td>
                    <td
                      className={`py-2.5 pr-3 font-mono font-semibold ${
                        move.quantityChange >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      <span>{formattedChange}</span>
                      {move.previousStock !== null &&
                        move.previousStock !== undefined &&
                        move.newStock !== null &&
                        move.newStock !== undefined && (
                          <span className="ml-1.5 text-xs font-normal text-stone-500">
                            ({move.previousStock} → {move.newStock})
                          </span>
                        )}
                    </td>
                    <td className="py-2.5 pr-3 text-stone-600">{move.reason}</td>
                    <td className="py-2.5 text-right text-xs text-stone-500">
                      {new Date(move.timestamp).toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
