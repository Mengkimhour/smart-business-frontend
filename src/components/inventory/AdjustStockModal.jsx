import { useEffect, useState } from "react";
import { cn } from "../../utils/cn.js";
import { useI18n } from "../../i18n/index.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { api, errorMessage } from "../../services/api.js";
import { MAX_QUANTITY, MIN_REASON } from "../../config/limits.js";
import { roundTo } from "../../services/currency.js";
import { useAsync } from "../../hooks/index.js";
import { useLookups } from "../data-display/ResourcePage.jsx";
import { Alert, Avatar, Button, Field, Input, Modal, RadioGroup, Select, useToast } from "../ui/index.js";

/** Add or remove stock of one product in one branch. */
export function AdjustStockModal({ product, branchId: startBranch, onClose, onSaved }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const { data: lookups } = useLookups(["branches"]);
  const branches = lookups.branches || [];
  const [chosen, setChosen] = useState(startBranch || user?.branch_id || "");
  const branchId = chosen || (branches.length === 1 ? branches[0].id : "");
  const [type, setType] = useState("in");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // The number to change is the stock of the chosen branch, not of all branches together
  const current = useAsync(async () => (branchId ? (await api.get("products", product.id, { branch_id: branchId })).stock : null), [product.id, branchId]);
  const stock = current.loading ? null : current.data;
  const n = Number(qty) || 0;
  const after = stock === null ? null : roundTo(stock + (type === "in" ? n : -n), 3);

  useEffect(() => setError(null), [branchId, type, qty, reason]);

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!branchId) return setError(t("pos.selectBranch"));
    if (n <= 0) return setError(t("inventory.invalidQty"));
    if (n > MAX_QUANTITY) return setError(t("validation.max", { max: MAX_QUANTITY.toLocaleString("en-US") }));
    if (after !== null && after < 0) return setError(t("pos.exceedsStock"));
    if (reason.trim().length < MIN_REASON) return setError(t("orders.reasonRequired"));
    setSaving(true);
    setError(null);
    try {
      await api.adjustStock({ product_id: product.id, branch_id: Number(branchId), type, qty: n, reason: reason.trim() });
      toast.success(t("inventory.adjusted"));
      onSaved?.();
      onClose();
    } catch (err) {
      setError(errorMessage(err, t));
      current.reload();
    } finally {
      setSaving(false);
    }
    return undefined;
  };

  return (
    <Modal
      open
      onClose={saving ? undefined : onClose}
      title={t("inventory.adjustTitle", { name: product.name })}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving} className="w-full sm:w-auto">
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="adjust-form" loading={saving} className="w-full sm:w-auto">
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id="adjust-form" onSubmit={submit} noValidate className="space-y-4">
        {error && <Alert variant="danger">{error}</Alert>}
        <div className="flex items-center gap-3 rounded-md bg-surface-muted p-3">
          <Avatar src={product.image} name={product.name} size="md" shape="square" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-fg">{product.name}</p>
            <p className="font-mono text-xs text-fg-muted">{product.sku}</p>
          </div>
          <div className="text-right">
            <p className="text-[11px] uppercase tracking-wide text-fg-muted">{t("inventory.onHand")}</p>
            <p className="text-lg font-semibold tabular">{stock ?? "—"}</p>
          </div>
        </div>
        <Field label={t("common.branch")} htmlFor="adj-branch" required>
          <Select id="adj-branch" value={branchId} onChange={(e) => setChosen(e.target.value)} placeholder={t("pos.selectBranch")} options={branches.map((b) => ({ value: b.id, label: b.name }))} />
        </Field>
        <Field label={t("inventory.adjustmentType")}>
          <RadioGroup
            name="adj-type"
            value={type}
            onChange={setType}
            options={[
              { value: "in", label: t("inventory.increase") },
              { value: "out", label: t("inventory.decrease") },
            ]}
          />
        </Field>
        <Field label={t("common.quantity")} htmlFor="adj-qty" required>
          <Input id="adj-qty" type="number" inputMode="decimal" min={0} step="any" value={qty} onChange={(e) => setQty(e.target.value)} data-autofocus />
        </Field>
        <Field label={t("inventory.reason")} htmlFor="adj-reason" required>
          <Input id="adj-reason" value={reason} maxLength={255} onChange={(e) => setReason(e.target.value)} placeholder={t("inventory.reasonPlaceholder")} />
        </Field>
        <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
          <span className="text-fg-secondary">
            {t("inventory.before")} → {t("inventory.after")}
          </span>
          <span className="font-semibold tabular">
            {stock ?? "—"} → <span className={cn(after === null ? "text-fg-muted" : after < 0 ? "text-danger" : after <= product.reorder_level ? "text-warning-dark" : "text-success-dark")}>{after ?? "—"}</span>
          </span>
        </div>
      </form>
    </Modal>
  );
}
