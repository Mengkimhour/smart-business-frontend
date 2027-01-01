import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useI18n } from "../../i18n/index.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { api, errorMessage, searchProducts } from "../../services/api.js";
import { useAsync } from "../../hooks/index.js";
import { useLookups } from "../data-display/ResourcePage.jsx";
import { Alert, Button, Field, Input, Modal, SearchSelect, Select, useToast } from "../ui/index.js";

let nextKey = 1;
const emptyLine = () => ({ key: nextKey++, product: null, quantity: "" });

/** Move stock from one branch to another. */
export function TransferModal({ onClose, onSaved }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const { data: lookups } = useLookups(["branches"]);
  // Stock leaves only the branches of this user, but it can go to every branch
  const branches = lookups.branches || [];
  const targets = useAsync(() => api.branchOptions({ all: 1 }), []).data || branches;
  const [from, setFrom] = useState(user?.branch_id ? String(user.branch_id) : "");
  const [to, setTo] = useState("");
  const [items, setItems] = useState(() => [emptyLine()]);
  const [note, setNote] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const setItem = (key, patch) => setItems((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const options = (rows, other) => rows.map((b) => ({ value: b.id, label: b.name, disabled: String(b.id) === String(other) }));

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!from || !to || from === to) return setError(t("inventory.transferBranchError"));
    if (items.some((i) => !i.product || !(Number(i.quantity) > 0))) return setError(t("inventory.transferItemError"));
    if (new Set(items.map((i) => i.product.id)).size !== items.length) return setError(t("inventory.transferDuplicate"));
    const short = items.find((i) => Number(i.quantity) > i.product.stock);
    if (short) return setError(t("inventory.notEnough", { name: short.product.name, count: short.product.stock }));
    setSaving(true);
    setError(null);
    try {
      await api.transferStock({
        from_branch_id: Number(from),
        to_branch_id: Number(to),
        note: note.trim() || null,
        items: items.map((i) => ({ product_id: i.product.id, quantity: Number(i.quantity) })),
      });
      toast.success(t("inventory.transferCreated"));
      onSaved?.();
      onClose();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setSaving(false);
    }
    return undefined;
  };

  return (
    <Modal
      open
      onClose={saving ? undefined : onClose}
      closeOnOverlay={false}
      title={t("inventory.createTransfer")}
      size="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving} className="w-full sm:w-auto">
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="transfer-form" loading={saving} className="w-full sm:w-auto">
            {t("inventory.transfer")}
          </Button>
        </>
      }
    >
      <form id="transfer-form" onSubmit={submit} noValidate className="space-y-4">
        {error && <Alert variant="danger">{error}</Alert>}
        {targets.length === 1 && <Alert variant="info">{t("inventory.transferNeedsBranches")}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("inventory.sourceBranch")} htmlFor="source-branch" required>
            <Select
              id="source-branch"
              value={from}
              placeholder={t("pos.selectBranch")}
              options={options(branches, to)}
              onChange={(e) => {
                setFrom(e.target.value);
                // The stock shown for the chosen products belongs to the old branch
                setItems([emptyLine()]);
              }}
            />
          </Field>
          <Field label={t("inventory.destinationBranch")} htmlFor="destination-branch" required>
            <Select id="destination-branch" value={to} placeholder={t("pos.selectBranch")} options={options(targets, from)} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium text-fg">{t("inventory.transferredProducts")}</p>
          {items.map((item) => (
            <div key={item.key} className="grid grid-cols-[minmax(0,1fr)_100px_40px] gap-2">
              <SearchSelect
                value={item.product}
                onChange={(product) => setItem(item.key, { product })}
                search={(text) => searchProducts(text, from)}
                getLabel={(p) => `${p.name} (${p.sku})`}
                getHint={(p) => `${p.stock} ${p.unit || ""}`}
                placeholder={t("inventory.selectProduct")}
                aria-label={t("inventory.selectProduct")}
                disabled={!from}
              />
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={item.quantity}
                onChange={(e) => setItem(item.key, { quantity: e.target.value })}
                placeholder={item.product ? `≤ ${item.product.stock}` : t("common.quantity")}
                aria-label={t("common.quantity")}
              />
              <Button type="button" variant="ghost" icon aria-label={t("common.delete")} disabled={items.length === 1} onClick={() => setItems((rows) => rows.filter((r) => r.key !== item.key))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" leftIcon={Plus} onClick={() => setItems((rows) => [...rows, emptyLine()])}>
            {t("common.add")}
          </Button>
        </div>
        <Field label={t("inventory.transferNote")} htmlFor="transfer-note">
          <Input id="transfer-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder={t("inventory.transferNotePlaceholder")} />
        </Field>
      </form>
    </Modal>
  );
}
