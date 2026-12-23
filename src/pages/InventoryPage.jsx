import { useMemo, useState } from "react";
import { Warehouse, Boxes, AlertTriangle, PackageX, DollarSign, SlidersHorizontal, ArrowLeftRight, Plus, Trash2 } from "lucide-react";
import { cn } from "../utils/cn.js";
import { useI18n } from "../i18n/index.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useFormat } from "../context/CurrencyContext.jsx";
import { api, errorKey } from "../services/api.js";
import { useAsync } from "../hooks/index.js";
import { PageHeader } from "../components/layout/PageHeader.jsx";
import { ResourcePage } from "../components/data-display/ResourcePage.jsx";
import { StatCard } from "../components/data-display/StatCard.jsx";
import { StatusBadge } from "../components/data-display/StatusBadge.jsx";
import { Avatar, Tabs, Modal, Button, Field, Input, RadioGroup, Alert, useToast } from "../components/ui/index.js";

function AdjustStockModal({ product, onClose, onSaved }) {
  const { t } = useI18n();
  const toast = useToast();
  const [type, setType] = useState("in");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const n = Number(qty) || 0;
  const after = product ? product.stock + (type === "in" ? n : -n) : 0;

  const submit = async (e) => {
    e.preventDefault();
    if (n <= 0) return setError(t("inventory.invalidQty"));
    if (after < 0) return setError(t("pos.exceedsStock"));
    setSaving(true);
    setError(null);
    try {
      await api.adjustStock({ product_id: product.id, type, qty: n, reason });
      toast.success(t("inventory.adjusted"));
      onSaved();
      onClose();
    } catch (err) {
      setError(t(errorKey(err)));
    } finally {
      setSaving(false);
    }
    return undefined;
  };

  return (
    <Modal
      open={!!product}
      onClose={saving ? undefined : onClose}
      title={product ? t("inventory.adjustTitle", { name: product.name }) : ""}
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
      {product && (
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
              <p className="text-lg font-semibold tabular">{product.stock}</p>
            </div>
          </div>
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
            <Input id="adj-qty" type="number" min={1} step={1} value={qty} onChange={(e) => setQty(e.target.value)} data-autofocus />
          </Field>
          <Field label={t("inventory.reason")} htmlFor="adj-reason">
            <Input id="adj-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("inventory.reasonPlaceholder")} />
          </Field>
          <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
            <span className="text-fg-secondary">
              {t("inventory.before")} → {t("inventory.after")}
            </span>
            <span className="font-semibold tabular">
              {product.stock} → <span className={cn(after < 0 ? "text-danger" : after <= product.reorder_level ? "text-warning-dark" : "text-success-dark")}>{after}</span>
            </span>
          </div>
        </form>
      )}
    </Modal>
  );
}

function TransferModal({ open, onClose, onSaved }) {
  const { t } = useI18n();
  const toast = useToast();
  const branchesState = useAsync(() => api.list("branches", { perPage: 500 }), [open]);
  const productsState = useAsync(() => api.list("products", { perPage: 500 }), [open]);
  const [sourceId, setSourceId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [items, setItems] = useState([{ product_id: "", quantity: "" }]);
  const [note, setNote] = useState("");
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const branches = branchesState.data?.data || [];
  const products = productsState.data?.data || [];

  const setItem = (index, key, value) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, [key]: value } : row));

  const submit = async (e) => {
    e.preventDefault();
    if (!sourceId || !destinationId || sourceId === destinationId) return setError(t("inventory.transferBranchError"));
    const invalid = items.some((item) => !item.product_id || Number(item.quantity) <= 0);
    if (invalid) return setError(t("inventory.transferItemError"));
    setSaving(true);
    setError(null);
    try {
      await api.transferStock({
        source_branch_id: Number(sourceId),
        destination_branch_id: Number(destinationId),
        items: items.map((item) => ({ product_id: Number(item.product_id), quantity: Number(item.quantity) })),
        note,
      });
      toast.success(t("inventory.transferCreated"));
      onSaved();
      onClose();
    } catch (err) {
      setError(t(errorKey(err)));
    } finally {
      setSaving(false);
    }
  };

  const selectClass = "h-10 w-full rounded-md border border-border bg-surface px-3 text-sm text-fg";

  return (
    <Modal open={open} onClose={saving ? undefined : onClose} title={t("inventory.createTransfer")} size="lg" footer={
      <>
        <Button variant="outline" onClick={onClose} disabled={saving}>{t("common.cancel")}</Button>
        <Button type="submit" form="transfer-form" loading={saving}>{t("inventory.transfer")}</Button>
      </>
    }>
      <form id="transfer-form" onSubmit={submit} noValidate className="space-y-4">
        {error && <Alert variant="danger">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("inventory.sourceBranch")} htmlFor="source-branch" required>
            <select id="source-branch" className={selectClass} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
              <option value="">--</option>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </Field>
          <Field label={t("inventory.destinationBranch")} htmlFor="destination-branch" required>
            <select id="destination-branch" className={selectClass} value={destinationId} onChange={(e) => setDestinationId(e.target.value)}>
              <option value="">--</option>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </Field>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium text-fg">{t("inventory.transferredProducts")}</p>
          {items.map((item, index) => (
            <div key={index} className="grid grid-cols-[1fr_100px_40px] gap-2">
              <select className={selectClass} value={item.product_id} onChange={(e) => setItem(index, "product_id", e.target.value)} aria-label={t("inventory.selectProduct")}>
                <option value="">-- {t("inventory.selectProduct")} --</option>
                {products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.stock ?? 0})</option>)}
              </select>
              <Input type="number" min={1} step={1} value={item.quantity} onChange={(e) => setItem(index, "quantity", e.target.value)} placeholder={t("common.quantity")} />
              <Button type="button" variant="ghost" icon aria-label={t("common.delete")} disabled={items.length === 1} onClick={() => setItems((rows) => rows.filter((_, i) => i !== index))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" leftIcon={Plus} onClick={() => setItems((rows) => [...rows, { product_id: "", quantity: "" }])}>
            {t("common.add")}
          </Button>
        </div>
        <Field label={t("inventory.transferNote")} htmlFor="transfer-note">
          <Input id="transfer-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("inventory.transferNotePlaceholder")} />
        </Field>
      </form>
    </Modal>
  );
}

export default function InventoryPage() {
  const { t } = useI18n();
  const fmt = useFormat();
  const { can } = useAuth();
  const [tab, setTab] = useState("stock");
  const [refresh, setRefresh] = useState(0);
  const [adjust, setAdjust] = useState(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [selectedTransfer, setSelectedTransfer] = useState(null);
  const stats = useAsync(() => api.reports({ range: "last30" }).then((r) => r.inventory), [refresh]);
  const transfers = useAsync(() => api.listTransfers(), [tab, refresh]);
  const s = stats.data;

  const stockConfig = useMemo(
    () => ({
      resource: "products",
      permissionKey: "inventory",
      itemKey: "products.item",
      titleKey: "inventory.title",
      hideHeader: true,
      searchPlaceholderKey: "products.searchPlaceholder",
      emptyTitleKey: "products.empty",
      emptyHintKey: "products.emptyHint",
      icon: Warehouse,
      lookups: ["categories"],
      canCreate: false,
      canUpdate: false,
      canDelete: false,
      selectable: false,
      view: false,
      defaultSort: { key: "stock", dir: "asc" },
      columns: [
        { key: "id", labelKey: "common.id", sortable: true, render: (r) => <span className="font-mono text-xs text-fg-secondary">{r.id}</span> },
        {
          key: "name",
          labelKey: "products.item",
          primary: true,
          sortable: true,
          render: (r) => <p className="truncate font-medium text-fg">{r.name}</p>,
        },
        {
          key: "image",
          labelKey: "common.image",
          render: (r) => <Avatar src={r.image} name={r.name} size="sm" shape="square" />,
        },
        { key: "category_name", labelKey: "common.category", sortable: true, hideOnMobile: true },
        { key: "stock", labelKey: "inventory.onHand", sortable: true, align: "right", render: (r) => <span className={cn("font-semibold tabular", r.stock <= 0 ? "text-danger" : r.stock <= r.reorder_level ? "text-warning-dark" : "text-fg")}>{r.stock}</span> },
        { key: "reorder_level", labelKey: "products.reorderLevel", sortable: true, align: "right", hideOnMobile: true, render: (r) => <span className="tabular">{r.reorder_level}</span> },
        { key: "stock_value", labelKey: "inventory.stockValue", align: "right", render: (r, { fmt: f }) => <span className="tabular">{f.currency(r.stock * r.cost_price)}</span> },
        { key: "status", labelKey: "common.status", sortable: true, align: "center", render: (r) => <StatusBadge status={r.status} /> },
      ],
      filters: [
        { key: "category_id", labelKey: "common.category", optionsFrom: "categories" },
        {
          key: "stock_status",
          labelKey: "products.stockLevel",
          options: [
            { value: "in_stock", labelKey: "status.in_stock" },
            { value: "low_stock", labelKey: "status.low_stock" },
            { value: "out_of_stock", labelKey: "status.out_of_stock" },
          ],
        },
      ],
      rowActions: (row) => [{ key: "adjust", labelKey: "inventory.adjust", icon: SlidersHorizontal, permission: "inventory.adjust", onClick: () => setAdjust(row) }],
    }),
    []
  );

  const movementsConfig = useMemo(
    () => ({
      resource: "stock_movements",
      permissionKey: "inventory",
      itemKey: "inventory.movements",
      titleKey: "inventory.movements",
      hideHeader: true,
      emptyTitleKey: "inventory.empty",
      emptyHintKey: "inventory.emptyHint",
      icon: ArrowLeftRight,
      canCreate: false,
      canUpdate: false,
      canDelete: false,
      selectable: false,
      view: false,
      columns: [
        { key: "id", labelKey: "common.id", sortable: true, render: (r) => <span className="font-mono text-xs text-fg-secondary">{r.id}</span> },
        {
          key: "product_name",
          labelKey: "common.product",
          primary: true,
          sortable: true,
          render: (r) => (
            <div className="flex items-center gap-3">
              <Avatar src={r.product_image} name={r.product_name} size="sm" shape="square" />
              <div className="min-w-0">
                <p className="truncate font-medium text-fg">{r.product_name}</p>
                <p className="font-mono text-xs text-fg-muted">{r.product_sku}</p>
              </div>
            </div>
          ),
        },
        { key: "type", labelKey: "common.type", sortable: true, align: "center", render: (r) => <StatusBadge status={r.type} /> },
        { key: "qty", labelKey: "common.quantity", sortable: true, align: "right", render: (r) => <span className={cn("font-semibold tabular", r.qty > 0 ? "text-success-dark" : "text-danger")}>{r.qty > 0 ? `+${r.qty}` : r.qty}</span> },
        { key: "reason", labelKey: "inventory.reason" },
        { key: "reference", labelKey: "common.reference", hideOnMobile: true, render: (r) => <span className="font-mono text-xs">{r.reference}</span> },
        { key: "user_name", labelKey: "common.user", hideOnMobile: true },
        { key: "created_at", labelKey: "common.date", sortable: true, render: (r, { fmt: f }) => f.dateTime(r.created_at) },
      ],
      filters: [
        {
          key: "type",
          labelKey: "common.type",
          options: [
            { value: "in", labelKey: "status.in" },
            { value: "out", labelKey: "status.out" },
            { value: "adjustment", labelKey: "status.adjustment" },
          ],
        },
        { key: "from", labelKey: "common.from", type: "date" },
        { key: "to", labelKey: "common.to", type: "date" },
      ],
    }),
    []
  );

  return (
    <>
      <PageHeader title={t("inventory.title")} description={t("inventory.subtitle")} />
      <div className="stagger mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard loading={stats.loading} label={t("inventory.stockValue")} value={fmt.currency(s?.stockValue)} icon={DollarSign} tone="primary" hint={s ? `${t("products.sellingPrice")}: ${fmt.currency(s.retailValue)}` : undefined} />
        <StatCard loading={stats.loading} label={t("inventory.totalUnits")} value={fmt.number(s?.totalUnits)} icon={Boxes} tone="info" />
        <StatCard loading={stats.loading} label={t("dashboard.lowStock")} value={fmt.number(s?.lowStock)} icon={AlertTriangle} tone="warning" />
        <StatCard loading={stats.loading} label={t("inventory.outOfStockCount")} value={fmt.number(s?.outOfStock)} icon={PackageX} tone="danger" />
      </div>
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "stock", label: t("inventory.stockOnHand"), icon: Warehouse },
          { key: "movements", label: t("inventory.movements"), icon: ArrowLeftRight },
          { key: "transfers", label: t("inventory.transfers"), icon: ArrowLeftRight },
        ]}
      />
      {tab === "stock" ? <ResourcePage key="stock" config={stockConfig} refreshKey={refresh} /> : tab === "movements" ? <ResourcePage key="movements" config={movementsConfig} refreshKey={refresh} /> : (
        <div className="rounded-xl border border-border bg-surface">
          <div className="flex items-center justify-between border-b border-border p-4">
            <div>
              <h2 className="font-semibold text-fg">{t("inventory.transferHistory")}</h2>
              <p className="text-sm text-fg-muted">{t("inventory.transferHistoryHint")}</p>
            </div>
            {can("inventory.transfer") && (
              <Button leftIcon={Plus} size="sm" onClick={() => setTransferOpen(true)}>
                {t("inventory.createTransfer")}
              </Button>
            )}
          </div>
          {transfers.loading ? (
            <div className="p-8 text-center text-sm text-fg-muted">{t("common.loading")}</div>
          ) : (transfers.data || []).length === 0 ? (
            <div className="p-8 text-center">
              <p className="font-medium text-fg">{t("inventory.noTransfers")}</p>
              <p className="mt-1 text-sm text-fg-muted">{t("inventory.noTransfersHint")}</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {(transfers.data || []).map((transfer) => (
                <button
                  key={transfer.reference}
                  type="button"
                  onClick={() => setSelectedTransfer(transfer)}
                  className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-surface-muted"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-semibold text-fg">{transfer.reference}</p>
                    <p className="mt-1 truncate text-sm text-fg-secondary">
                      {transfer.source_branch?.name || "—"} <span className="text-fg-muted">→</span> {transfer.destination_branch?.name || "—"}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <StatusBadge status={transfer.status} />
                    <p className="mt-1 text-xs text-fg-muted">{fmt.dateTime(transfer.created_at || transfer.date)}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {can("inventory.transfer") && <TransferModal open={transferOpen} onClose={() => setTransferOpen(false)} onSaved={() => setRefresh((x) => x + 1)} />}
      <Modal open={!!selectedTransfer} onClose={() => setSelectedTransfer(null)} title={t("inventory.transferDetails")} size="md">
        {selectedTransfer && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-border p-3"><p className="text-xs text-fg-muted">{t("inventory.sourceBranch")}</p><p className="mt-1 font-medium text-fg">{selectedTransfer.source_branch?.name || "—"}</p></div>
              <div className="rounded-md border border-border p-3"><p className="text-xs text-fg-muted">{t("inventory.destinationBranch")}</p><p className="mt-1 font-medium text-fg">{selectedTransfer.destination_branch?.name || "—"}</p></div>
            </div>
            <div className="flex items-center justify-between"><span className="font-mono text-sm">{selectedTransfer.reference}</span><StatusBadge status={selectedTransfer.status} /></div>
            {selectedTransfer.note && <p className="text-sm text-fg-secondary">{selectedTransfer.note}</p>}
            <div className="divide-y divide-border rounded-md border border-border">
              {(selectedTransfer.items || []).map((item) => (
                <div key={item.product_id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="text-fg">{item.product_name}</span>
                  <span className="font-semibold tabular text-fg">{fmt.number(item.quantity)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
      {can("inventory.adjust") && <AdjustStockModal product={adjust} onClose={() => setAdjust(null)} onSaved={() => setRefresh((x) => x + 1)} />}
    </>
  );
}
