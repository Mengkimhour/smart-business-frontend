import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useI18n } from "../../i18n/index.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { useFormat } from "../../context/CurrencyContext.jsx";
import { api, errorMessage, fieldErrors, searchProducts } from "../../services/api.js";
import { MAX_PRICE, MAX_QUANTITY } from "../../config/limits.js";
import { roundTo } from "../../services/currency.js";
import { toInputDate } from "../../utils/format.js";
import { useLookups } from "../data-display/ResourcePage.jsx";
import { Alert, Button, Field, Input, Modal, SearchSelect, Select, Textarea, useToast } from "../ui/index.js";

let nextKey = 1;
const emptyLine = () => ({ key: nextKey++, product: null, qty: 1, cost: "", costUsd: 0 });

export const PURCHASE_PAYMENT_METHODS = [
  { value: "cash", labelKey: "common.cash" },
  { value: "bank_transfer", labelKey: "common.bankTransfer" },
  { value: "card", labelKey: "common.card" },
];

/** Same rule as the server: only the line total is rounded, never the unit cost. */
export const lineTotal = (line) => roundTo((Number(line.qty) || 0) * line.costUsd, 2);

/** Create a purchase, or change one that is not received yet. */
export function PurchaseFormModal({ purchase, onClose, onSaved }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const fmt = useFormat();
  const money = fmt.money;
  const toast = useToast();
  const { data: lookups } = useLookups(["suppliers", "branches"]);
  const isEdit = !!purchase;

  // The unit cost keeps 4 decimals, so a cost in riel is not lost when it is changed to USD
  const shownCost = (usd) => (money.display === money.base ? roundTo(usd, 4) : money.fromBase(usd));
  const [supplierId, setSupplierId] = useState(purchase ? String(purchase.supplier_id) : "");
  const [branchId, setBranchId] = useState(String((purchase ? purchase.branch_id : user?.branch_id) ?? ""));
  const [expected, setExpected] = useState(purchase ? (purchase.expected_at ? toInputDate(purchase.expected_at) : "") : toInputDate(new Date(Date.now() + 5 * 86400000)));
  const [note, setNote] = useState(purchase?.note || "");
  const [items, setItems] = useState(() =>
    purchase
      ? purchase.items.map((i) => ({ key: nextKey++, product: { id: i.product_id, name: i.name, sku: i.sku }, qty: i.qty, cost: shownCost(i.cost), costUsd: i.cost }))
      : [emptyLine()]
  );
  const [paymentStatus, setPaymentStatus] = useState("unpaid");
  const [amountPaid, setAmountPaid] = useState("");
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);

  const suppliers = (lookups.suppliers || []).filter((s) => s.status === "active" || String(s.id) === supplierId);
  const branches = lookups.branches || [];
  const total = roundTo(items.reduce((sum, i) => sum + lineTotal(i), 0), 2);

  const setItem = (key, patch) => setItems((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const setCost = (key, cost) => setItem(key, { cost, costUsd: money.toBase(cost, { decimals: 4 }) });

  const validate = () => {
    const errs = {};
    if (!supplierId) errs.supplier_id = t("validation.required");
    const chosen = items.filter((i) => i.product);
    if (!chosen.length) errs.items = t("purchases.needItems");
    else if (chosen.some((i) => !(Number(i.qty) > 0))) errs.items = t("purchases.needQty");
    else if (chosen.some((i) => i.cost === "" || Number(i.cost) < 0)) errs.items = t("purchases.needCost");
    else if (chosen.some((i) => Number(i.qty) > MAX_QUANTITY || i.costUsd > MAX_PRICE)) errs.items = t("validation.tooLarge");
    if (!isEdit && paymentStatus === "partial") {
      const paid = money.toBase(amountPaid);
      if (!(paid > 0 && paid < total)) errs.amount_paid = t("purchases.partialAmount");
    }
    return errs;
  };

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    setFormError(null);
    const payload = {
      supplier_id: Number(supplierId),
      branch_id: branchId ? Number(branchId) : null,
      expected_at: expected || null,
      note: note.trim() || null,
      items: items.filter((i) => i.product).map((i) => ({ product_id: i.product.id, qty: Number(i.qty), cost: i.costUsd })),
    };
    if (!isEdit) {
      payload.payment_status = paymentStatus;
      if (paymentStatus !== "unpaid") {
        payload.payment_method = method;
        payload.payment_reference = reference.trim() || null;
      }
      if (paymentStatus === "partial") payload.amount_paid = money.toBase(amountPaid);
    }
    try {
      const saved = isEdit ? await api.update("purchases", purchase.id, payload) : await api.createPurchase(payload);
      toast.success(t(isEdit ? "common.updated" : "common.created", { item: t("purchases.item") }));
      onSaved(saved);
      onClose();
    } catch (err) {
      setErrors(fieldErrors(err, t));
      setFormError(errorMessage(err, t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={saving ? undefined : onClose}
      closeOnOverlay={false}
      title={isEdit ? t("form.editTitle", { item: purchase.number }) : t("purchases.add")}
      size="xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving} className="w-full sm:w-auto">
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="purchase-form" loading={saving} className="w-full sm:w-auto">
            {t(isEdit ? "common.saveChanges" : "common.save")}
          </Button>
        </>
      }
    >
      <form id="purchase-form" onSubmit={submit} noValidate className="space-y-6">
        {formError && <Alert variant="danger">{formError}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label={t("common.supplier")} htmlFor="po-supplier" required error={errors.supplier_id}>
            <Select id="po-supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} placeholder={t("form.selectPlaceholder")} options={suppliers.map((s) => ({ value: s.id, label: s.name }))} error={!!errors.supplier_id} />
          </Field>
          <Field label={t("common.branch")} htmlFor="po-branch" hint={t("purchases.branchHint")} error={errors.branch_id}>
            <Select id="po-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} placeholder={t("form.selectPlaceholder")} options={branches.map((b) => ({ value: b.id, label: b.name }))} />
          </Field>
          <Field label={t("purchases.expected")} htmlFor="po-expected" error={errors.expected_at}>
            <Input id="po-expected" type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />
          </Field>
        </div>

        <fieldset className="min-w-0">
          <legend className="mb-3 text-sm font-semibold text-fg">{t("common.items")}</legend>
          {errors.items && (
            <Alert variant="danger" className="mb-3">
              {errors.items}
            </Alert>
          )}
          <div className="space-y-3">
            {items.map((it, idx) => (
              <div key={it.key} className="grid grid-cols-[1fr_auto] gap-2 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,1fr)_90px_130px_110px_36px] sm:items-end sm:border-0 sm:p-0">
                <Field label={t("common.product")} htmlFor={`po-p-${it.key}`} className="col-span-2 sm:col-span-1" inline={idx > 0 ? "sm" : false}>
                  <SearchSelect
                    id={`po-p-${it.key}`}
                    value={it.product}
                    onChange={(product) => setItem(it.key, { product, costUsd: Number(product?.cost_price) || 0, cost: product?.cost_price != null ? shownCost(product.cost_price) : "" })}
                    search={(text) => searchProducts(text, branchId)}
                    getLabel={(p) => `${p.name} (${p.sku})`}
                    getHint={(p) => `${p.stock} ${p.unit || ""}`}
                    placeholder={t("purchases.selectProduct")}
                  />
                </Field>
                <Field label={t("common.quantity")} htmlFor={`po-q-${it.key}`} inline={idx > 0 ? "sm" : false}>
                  <Input id={`po-q-${it.key}`} type="number" inputMode="decimal" min={0} step="any" value={it.qty} onChange={(e) => setItem(it.key, { qty: e.target.value })} />
                </Field>
                <Field label={`${t("purchases.unitCost")} (${money.display})`} htmlFor={`po-c-${it.key}`} inline={idx > 0 ? "sm" : false}>
                  <Input id={`po-c-${it.key}`} type="number" inputMode="decimal" min={0} step="any" addonLeft={money.symbol} value={it.cost} onChange={(e) => setCost(it.key, e.target.value)} className="tabular" />
                </Field>
                <div className="flex items-center justify-between sm:block">
                  <span className="text-xs text-fg-muted sm:hidden">{t("purchases.lineTotal")}</span>
                  {idx === 0 && <span className="mb-1.5 hidden text-sm font-medium text-fg sm:block">{t("purchases.lineTotal")}</span>}
                  <p className="flex h-9 items-center justify-end text-sm font-medium tabular sm:justify-start">{fmt.currency(lineTotal(it))}</p>
                </div>
                <Button variant="ghost" size="sm" icon onClick={() => setItems((rows) => rows.filter((r) => r.key !== it.key))} aria-label={t("common.delete")} className="justify-self-end text-fg-muted hover:text-danger" disabled={items.length === 1}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <Button variant="outline" size="sm" leftIcon={Plus} onClick={() => setItems((rows) => [...rows, emptyLine()])}>
              {t("purchases.addItem")}
            </Button>
            <p className="text-sm text-fg-secondary">
              {t("common.total")}: <span className="text-base font-semibold text-fg tabular">{fmt.currency(total)}</span>
            </p>
          </div>
        </fieldset>

        {!isEdit && (
          <fieldset className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold text-fg">{t("pos.payment")}</legend>
            <Field label={t("common.paymentStatus")} htmlFor="po-pay">
              <Select id="po-pay" value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} options={["unpaid", "partial", "paid"].map((s) => ({ value: s, label: t(`status.${s}`) }))} />
            </Field>
            {paymentStatus === "partial" && (
              <Field label={`${t("purchases.amountPaid")} (${money.display})`} htmlFor="po-paid" required error={errors.amount_paid}>
                <Input id="po-paid" type="number" inputMode="decimal" min={0} step={money.step} addonLeft={money.symbol} value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} error={!!errors.amount_paid} className="tabular" />
              </Field>
            )}
            {paymentStatus !== "unpaid" && (
              <>
                <Field label={t("common.paymentMethod")} htmlFor="po-method">
                  <Select id="po-method" value={method} onChange={(e) => setMethod(e.target.value)} options={PURCHASE_PAYMENT_METHODS.map((m) => ({ value: m.value, label: t(m.labelKey) }))} />
                </Field>
                <Field label={`${t("common.reference")} (${t("common.optional")})`} htmlFor="po-reference">
                  <Input id="po-reference" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
                </Field>
              </>
            )}
          </fieldset>
        )}

        <Field label={t("common.note")} htmlFor="po-note" error={errors.note}>
          <Textarea id="po-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}
