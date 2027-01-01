import { useState } from "react";
import { useI18n } from "../../i18n/index.jsx";
import { useFormat } from "../../context/CurrencyContext.jsx";
import { api } from "../../services/api.js";
import { RefundDialog } from "../orders/RefundDialog.jsx";
import { Button, Field, Modal, SearchSelect } from "../ui/index.js";

/** A return always starts from the original order: find it, then choose the items. */
export function RefundLookup({ onClose, onSaved }) {
  const { t } = useI18n();
  const fmt = useFormat();
  const [order, setOrder] = useState(null);

  if (order) return <RefundDialog order={order} onClose={onClose} onSaved={onSaved} />;

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t("refunds.action")}
      description={t("refunds.lookupHint")}
      bodyClassName="min-h-[320px]"
      footer={
        <Button variant="outline" onClick={onClose} className="w-full sm:w-auto">
          {t("common.cancel")}
        </Button>
      }
    >
      <Field label={t("orders.number")} htmlFor="refund-order">
        <SearchSelect
          id="refund-order"
          value={null}
          onChange={setOrder}
          search={(text) => api.list("orders", { perPage: 20, search: text, filters: { status: "completed" } }).then((r) => r.data)}
          getLabel={(o) => `${o.number} · ${o.customer_name || t("customers.walkIn")}`}
          getHint={(o) => `${fmt.currency(o.total, { currency: o.currency, rate: o.exchange_rate })} · ${fmt.date(o.created_at)}`}
          placeholder={t("refunds.lookupPlaceholder")}
        />
      </Field>
    </Modal>
  );
}
