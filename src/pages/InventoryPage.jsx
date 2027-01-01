import { useMemo, useState } from "react";
import { Warehouse, Boxes, AlertTriangle, PackageX, DollarSign, SlidersHorizontal, ArrowLeftRight, Plus } from "lucide-react";
import { cn } from "../utils/cn.js";
import { useI18n } from "../i18n/index.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useFormat } from "../context/CurrencyContext.jsx";
import { api } from "../services/api.js";
import { useAsync } from "../hooks/index.js";
import { PageHeader } from "../components/layout/PageHeader.jsx";
import { ResourcePage, useLookups } from "../components/data-display/ResourcePage.jsx";
import { StatCard } from "../components/data-display/StatCard.jsx";
import { StatusBadge } from "../components/data-display/StatusBadge.jsx";
import { AdjustStockModal } from "../components/inventory/AdjustStockModal.jsx";
import { TransferModal } from "../components/inventory/TransferModal.jsx";
import { Avatar, Tabs, Modal, Button, Select } from "../components/ui/index.js";

export default function InventoryPage() {
  const { t } = useI18n();
  const fmt = useFormat();
  const { can } = useAuth();
  const seesCost = can("products.cost");
  const [tab, setTab] = useState("stock");
  const [refresh, setRefresh] = useState(0);
  const [adjust, setAdjust] = useState(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [selectedTransfer, setSelectedTransfer] = useState(null);
  const [branchId, setBranchId] = useState("");
  const { data: lookups } = useLookups(["branches"]);
  const branches = lookups.branches || [];
  const stats = useAsync(() => api.inventorySummary({ branch_id: branchId || undefined }), [refresh, branchId]);
  const s = stats.data;

  // Every tab and every card shows the same branch
  const baseFilters = useMemo(() => ({ branch_id: branchId || undefined }), [branchId]);

  const stockConfig = useMemo(
    () => ({
      resource: "products",
      permissionKey: "inventory",
      baseFilters,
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
        ...(seesCost ? [{ key: "stock_value", labelKey: "inventory.stockValue", align: "right", render: (r, { fmt: f }) => <span className="tabular">{f.currency(r.stock * r.cost_price)}</span> }] : []),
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
    [baseFilters, seesCost]
  );

  const movementsConfig = useMemo(
    () => ({
      resource: "stock_movements",
      permissionKey: "inventory",
      baseFilters,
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
        { key: "id", labelKey: "common.id", render: (r) => <span className="font-mono text-xs text-fg-secondary">{r.id}</span> },
        {
          key: "product_name",
          labelKey: "common.product",
          primary: true,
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
        { key: "qty", labelKey: "common.quantity", align: "right", render: (r) => <span className={cn("font-semibold tabular", r.qty > 0 ? "text-success-dark" : "text-danger")}>{r.qty > 0 ? `+${r.qty}` : r.qty}</span> },
        { key: "branch_name", labelKey: "common.branch", hideOnMobile: true },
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
    [baseFilters]
  );

  const transfersConfig = useMemo(
    () => ({
      resource: "transfers",
      permissionKey: "inventory",
      itemKey: "inventory.transfers",
      titleKey: "inventory.transferHistory",
      hideHeader: true,
      emptyTitleKey: "inventory.noTransfers",
      emptyHintKey: "inventory.noTransfersHint",
      icon: ArrowLeftRight,
      canCreate: false,
      canUpdate: false,
      canDelete: false,
      selectable: false,
      view: false,
      columns: [
        { key: "reference", labelKey: "common.reference", primary: true, sortable: true, render: (r) => <span className="font-mono text-sm font-semibold text-fg">{r.reference}</span> },
        { key: "from_branch_name", labelKey: "inventory.sourceBranch" },
        { key: "to_branch_name", labelKey: "inventory.destinationBranch" },
        { key: "items_count", labelKey: "common.items", align: "right", render: (r) => <span className="tabular">{r.items_count ?? r.items?.length}</span> },
        { key: "created_by_name", labelKey: "common.user", hideOnMobile: true },
        { key: "status", labelKey: "common.status", align: "center", render: (r) => <StatusBadge status={r.status} /> },
        { key: "created_at", labelKey: "common.date", sortable: true, render: (r, { fmt: f }) => f.dateTime(r.created_at) },
      ],
      filters: [
        { key: "from", labelKey: "common.from", type: "date" },
        { key: "to", labelKey: "common.to", type: "date" },
      ],
      onRowClick: setSelectedTransfer,
    }),
    []
  );

  return (
    <>
      <PageHeader
        title={t("inventory.title")}
        description={t("inventory.subtitle")}
        actions={
          <>
            {branches.length > 1 && (
              <Select className="min-w-[180px]" value={branchId} onChange={(e) => setBranchId(e.target.value)} placeholder={t("dashboard.allBranches")} options={branches.map((b) => ({ value: b.id, label: b.name }))} aria-label={t("common.branch")} />
            )}
            {can("inventory.transfer") && (
              <Button leftIcon={Plus} onClick={() => setTransferOpen(true)}>
                {t("inventory.createTransfer")}
              </Button>
            )}
          </>
        }
      />
      <div className="stagger mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {seesCost ? (
          <StatCard loading={stats.loading} label={t("inventory.stockValue")} value={s ? fmt.currency(s.stockValue) : "—"} icon={DollarSign} tone="primary" hint={s ? `${t("products.sellingPrice")}: ${fmt.currency(s.retailValue)}` : undefined} />
        ) : (
          <StatCard loading={stats.loading} label={t("inventory.retailValue")} value={s ? fmt.currency(s.retailValue) : "—"} icon={DollarSign} tone="primary" />
        )}
        <StatCard loading={stats.loading} label={t("inventory.totalUnits")} value={s ? fmt.number(s.totalUnits) : "—"} icon={Boxes} tone="info" />
        <StatCard loading={stats.loading} label={t("dashboard.lowStock")} value={s ? fmt.number(s.lowStock) : "—"} icon={AlertTriangle} tone="warning" />
        <StatCard loading={stats.loading} label={t("inventory.outOfStockCount")} value={s ? fmt.number(s.outOfStock) : "—"} icon={PackageX} tone="danger" />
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
      {tab === "stock" && <ResourcePage key="stock" config={stockConfig} refreshKey={refresh} />}
      {tab === "movements" && <ResourcePage key="movements" config={movementsConfig} refreshKey={refresh} />}
      {tab === "transfers" && <ResourcePage key="transfers" config={transfersConfig} refreshKey={refresh} />}
      {transferOpen && <TransferModal onClose={() => setTransferOpen(false)} onSaved={() => setRefresh((x) => x + 1)} />}
      <Modal open={!!selectedTransfer} onClose={() => setSelectedTransfer(null)} title={t("inventory.transferDetails")} size="md">
        {selectedTransfer && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-border p-3"><p className="text-xs text-fg-muted">{t("inventory.sourceBranch")}</p><p className="mt-1 font-medium text-fg">{selectedTransfer.from_branch_name || "—"}</p></div>
              <div className="rounded-md border border-border p-3"><p className="text-xs text-fg-muted">{t("inventory.destinationBranch")}</p><p className="mt-1 font-medium text-fg">{selectedTransfer.to_branch_name || "—"}</p></div>
            </div>
            <div className="flex items-center justify-between"><span className="font-mono text-sm">{selectedTransfer.reference}</span><StatusBadge status={selectedTransfer.status} /></div>
            {selectedTransfer.note && <p className="text-sm text-fg-secondary">{selectedTransfer.note}</p>}
            <div className="divide-y divide-border rounded-md border border-border">
              {(selectedTransfer.items || []).map((item) => (
                <div key={item.product_id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="text-fg">{item.product_name}</span>
                  <span className="font-semibold tabular text-fg">{fmt.number(item.quantity, { digits: 3 })}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
      {adjust && <AdjustStockModal product={adjust} branchId={branchId} onClose={() => setAdjust(null)} onSaved={() => setRefresh((x) => x + 1)} />}
    </>
  );
}
