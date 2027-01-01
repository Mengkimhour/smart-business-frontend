import { CheckCircle2 } from "lucide-react";
import { useI18n } from "../../i18n/index.jsx";
import { useSettings } from "../../context/SettingsContext.jsx";
import { useFormat } from "../../context/CurrencyContext.jsx";
import { formatAmount, formatRate } from "../../services/currency.js";

const METHOD = { cash: "common.cash", card: "common.card", bank_transfer: "common.bankTransfer", qr: "common.oldQr" };

/**
 * Receipt of a saved sale. Prices are saved in USD and shown in the currency of the
 * sale with the rate of that day. "received" and "change" are already in the payment
 * currency and must never be converted again.
 */
export function Receipt({ sale }) {
  const { t } = useI18n();
  const fmt = useFormat();
  const { settings } = useSettings();
  const currency = sale.payment_currency || sale.currency || "USD";
  const price = (usd) => fmt.currency(usd, { currency: sale.currency, rate: sale.exchange_rate });
  const paid = (amount) => formatAmount(amount, currency);
  const cash = sale.payment_method === "cash";

  return (
    <div id="print-area" className="text-sm">
      <div className="text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-success no-print" aria-hidden="true" />
        <h2 className="mt-2 text-lg font-semibold text-fg">{t("pos.saleCompleted")}</h2>
        <p className="text-fg-muted">
          {sale.number} · {fmt.dateTime(sale.created_at)}
        </p>
      </div>

      <div className="mt-4 border-y border-dashed border-border py-3 text-center">
        {settings.business_logo && <img src={settings.business_logo} alt="" className="mx-auto mb-2 h-12 w-12 rounded-lg object-contain" />}
        <p className="font-semibold text-fg">{settings.business_name}</p>
        {settings.business_subtitle && <p className="text-xs text-fg-muted">{settings.business_subtitle}</p>}
        <p className="text-xs text-fg-muted">{[sale.branch_name, settings.business_address, settings.business_phone].filter(Boolean).join(" · ")}</p>
        <p className="text-xs text-fg-muted">
          {t("pos.cashier")}: {sale.user_name} · {sale.customer_name || t("customers.walkIn")}
        </p>
        {sale.currency && sale.currency !== "USD" && <p className="text-xs text-fg-muted">{t("pos.paidIn", { currency: sale.currency, rate: formatRate(sale.exchange_rate) })}</p>}
      </div>

      <table className="mt-3 w-full">
        <tbody>
          {(sale.items || []).map((i) => (
            <tr key={i.id ?? i.product_id}>
              <td className="py-1 pr-2">
                {i.name}{" "}
                <span className="text-fg-muted tabular">
                  × {i.qty} · {price(i.price)}
                </span>
              </td>
              <td className="py-1 text-right tabular">{price(i.qty * i.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="mt-3 space-y-1 border-t border-dashed border-border pt-3">
        {[
          [t("common.subtotal"), sale.subtotal],
          [t("common.discount"), -sale.discount],
          [t("common.tax"), sale.tax],
        ]
          .filter(([, v]) => Math.abs(v || 0) > 0)
          .map(([label, v]) => (
            <div key={label} className="flex justify-between text-fg-secondary">
              <dt>{label}</dt>
              <dd className="tabular">{price(v)}</dd>
            </div>
          ))}
        <div className="flex justify-between text-base font-semibold text-fg">
          <dt>{t("common.total")}</dt>
          <dd className="tabular">{sale.total_in_currency != null ? formatAmount(sale.total_in_currency, sale.currency) : price(sale.total)}</dd>
        </div>
        {!!sale.cash_rounding && (
          <>
            <div className="flex justify-between text-fg-secondary">
              <dt>{t("pos.cashRounding")}</dt>
              <dd className="tabular">{formatAmount(sale.cash_rounding, sale.currency, { sign: true })}</dd>
            </div>
            <div className="flex justify-between font-semibold text-fg">
              <dt>{t("pos.toPay")}</dt>
              <dd className="tabular">{formatAmount(sale.payable_in_currency, sale.currency)}</dd>
            </div>
          </>
        )}
        <div className="flex justify-between text-fg-secondary">
          <dt>{t("common.paymentMethod")}</dt>
          <dd>{t(METHOD[sale.payment_method] || "common.cash")}</dd>
        </div>
        {cash && sale.received != null && (
          <>
            <div className="flex justify-between text-fg-secondary">
              <dt>{t("pos.received")}</dt>
              <dd className="tabular">{paid(sale.received)}</dd>
            </div>
            <div className="flex justify-between text-fg-secondary">
              <dt>{t("pos.changeDue")}</dt>
              <dd className="tabular">{paid(sale.change ?? 0)}</dd>
            </div>
          </>
        )}
      </dl>
      <p className="mt-4 text-center text-xs text-fg-muted">{settings.receipt_footer || t("pos.thankYou")}</p>
    </div>
  );
}
