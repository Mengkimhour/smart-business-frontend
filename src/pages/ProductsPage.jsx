import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, Copy, Package, SlidersHorizontal } from "lucide-react";
import { useI18n } from "../i18n/index.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useSettings } from "../context/SettingsContext.jsx";
import { MAX_PRICE, MAX_QUANTITY } from "../config/limits.js";
import { api, errorMessage } from "../services/api.js";
import { AdjustStockModal } from "../components/inventory/AdjustStockModal.jsx";
import { ResourcePage, DetailList } from "../components/data-display/ResourcePage.jsx";
import { StatusBadge } from "../components/data-display/StatusBadge.jsx";
import { Avatar, ConfirmDialog, useToast } from "../components/ui/index.js";
import { cn } from "../utils/cn.js";

const STATUS_OPTIONS = [
  { value: "active", labelKey: "status.active" },
  { value: "inactive", labelKey: "status.inactive" },
];

export const productsConfig = {
  resource: "products",
  itemKey: "products.item",
  titleKey: "products.title",
  descriptionKey: "products.subtitle",
  addLabelKey: "products.add",
  searchPlaceholderKey: "products.searchPlaceholder",
  emptyTitleKey: "products.empty",
  emptyHintKey: "products.emptyHint",
  icon: Package,
  lookups: ["categories", "brands", "suppliers"],
  viewSize: "lg",
  columns: [
    { key: "id", labelKey: "common.id", sortable: true, render: (r) => <span className="font-mono text-xs text-fg-secondary">{r.id}</span> },
    {
      key: "name",
      labelKey: "products.item",
      primary: true,
      sortable: true,
      render: (row) => <p className="truncate font-medium text-fg">{row.name}</p>,
    },
    {
      key: "image",
      labelKey: "common.image",
      render: (r) => <Avatar src={r.image} name={r.name} size="sm" shape="square" />,
    },
    { key: "category_name", labelKey: "common.category", sortable: true },
    {
      key: "stock",
      labelKey: "products.onHand",
      sortable: true,
      align: "right",
      render: (r) => (
        <span className={cn("font-medium tabular", r.stock <= 0 ? "text-danger" : r.stock <= r.reorder_level ? "text-warning-dark" : "text-fg")}>
          {r.stock} <span className="text-xs font-normal text-fg-muted">{r.unit}</span>
        </span>
      ),
    },
    { key: "reorder_level", labelKey: "products.reorderLevel", sortable: true, align: "right", render: (r) => <span className="tabular">{r.reorder_level}</span> },
    { key: "stock_value", labelKey: "products.stockValue", align: "right", render: (r, { fmt }) => <span className="font-medium tabular">{fmt.currency(r.selling_price * r.stock)}</span> },
    { key: "status", labelKey: "common.status", sortable: true, align: "center", render: (r) => <StatusBadge status={r.status} /> },
  ],
  filters: [
    { key: "category_id", labelKey: "common.category", optionsFrom: "categories" },
    { key: "brand_id", labelKey: "common.brand", optionsFrom: "brands" },
    {
      key: "stock_status",
      labelKey: "products.stockLevel",
      options: [
        { value: "in_stock", labelKey: "status.in_stock" },
        { value: "low_stock", labelKey: "status.low_stock" },
        { value: "out_of_stock", labelKey: "status.out_of_stock" },
      ],
    },
    { key: "status", labelKey: "common.status", options: STATUS_OPTIONS },
  ],
  exportRow: (r, { t }) => ({
    [t("common.name")]: r.name,
    [t("products.sku")]: r.sku,
    [t("products.barcode")]: r.barcode,
    [t("common.category")]: r.category_name,
    [t("common.brand")]: r.brand_name,
    [t("common.supplier")]: r.supplier_name,
    ...(r.cost_price != null ? { [`${t("products.costPrice")} (USD)`]: Number(r.cost_price) } : {}),
    [`${t("products.sellingPrice")} (USD)`]: Number(r.selling_price),
    [`${t("products.wholesalePrice")} (USD)`]: Number(r.wholesale_price) > 0 ? Number(r.wholesale_price) : "",
    [t("products.stock")]: Number(r.stock),
    [t("common.unit")]: r.unit,
    [t("products.reorderLevel")]: Number(r.reorder_level),
    [t("common.status")]: t(`status.${r.status}`),
  }),
  form: {
    size: "xl",
    defaults: { status: "active", unit: "pcs", stock: 0, reorder_level: 10 },
    sections: [
      {
        titleKey: "common.basicInfo",
        fields: [
          { name: "name", labelKey: "common.name", type: "text", required: true, col: 2 },
          { name: "sku", labelKey: "products.sku", type: "text", required: true },
          { name: "barcode", labelKey: "products.barcode", type: "text" },
          { name: "category_id", labelKey: "common.category", type: "select", optionsFrom: "categories", required: true },
          { name: "brand_id", labelKey: "common.brand", type: "select", optionsFrom: "brands" },
          { name: "unit", labelKey: "common.unit", type: "text", placeholderKey: "products.unitPlaceholder" },
          { name: "supplier_id", labelKey: "common.supplier", type: "select", optionsFrom: "suppliers" },
          { name: "description", labelKey: "common.description", type: "textarea", col: 2 },
        ],
      },
      {
        titleKey: "products.pricing",
        fields: [
          { name: "cost_price", labelKey: "products.costPrice", type: "money", required: true, min: 0, max: MAX_PRICE, hintKey: "products.costHint" },
          { name: "selling_price", labelKey: "products.sellingPrice", type: "money", required: true, min: 0, max: MAX_PRICE },
          { name: "wholesale_price", labelKey: "products.wholesalePrice", type: "money", min: 0, max: MAX_PRICE, hintKey: "products.wholesaleHint" },
        ],
      },
      {
        titleKey: "products.inventory",
        fields: [
          { name: "stock", labelKey: "products.openingStock", type: "number", min: 0, max: MAX_QUANTITY, showOn: "create", hintKey: "products.openingStockHint" },
          { name: "reorder_level", labelKey: "products.reorderLevel", type: "number", min: 0, max: MAX_QUANTITY, hintKey: "products.reorderHint" },
        ],
      },
      {
        titleKey: "common.additionalInfo",
        fields: [
          { name: "image", labelKey: "common.imageUrl", type: "image", col: 2, hintKey: "form.imageHint" },
          { name: "status", labelKey: "common.status", type: "select", options: STATUS_OPTIONS, required: true },
        ],
      },
    ],
  },
  view: (row, { t, fmt }) => {
    const seesCost = row.cost_price != null;
    const margin = row.selling_price ? ((row.selling_price - row.cost_price) / row.selling_price) * 100 : 0;
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-4">
          <Avatar src={row.image} name={row.name} size="xl" shape="square" />
          <div className="min-w-0">
            <h3 className="truncate text-lg font-semibold text-fg">{row.name}</h3>
            <p className="font-mono text-xs text-fg-muted">{row.sku}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <StatusBadge status={row.status} />
              <StatusBadge status={row.stock_status} />
            </div>
          </div>
        </div>
        <DetailList
          items={[
            { label: t("common.category"), value: row.category_name },
            { label: t("common.brand"), value: row.brand_name },
            { label: t("common.supplier"), value: row.supplier_name },
            { label: t("products.barcode"), value: row.barcode },
            ...(seesCost ? [{ label: t("products.costPrice"), value: fmt.currency(row.cost_price) }] : []),
            { label: t("products.sellingPrice"), value: fmt.currency(row.selling_price) },
            { label: t("products.wholesalePrice"), value: Number(row.wholesale_price) > 0 ? fmt.currency(row.wholesale_price) : null },
            ...(seesCost ? [{ label: t("products.margin"), value: fmt.percent(margin, { signed: true }) }] : []),
            { label: t("common.unit"), value: row.unit },
            { label: t("products.stock"), value: `${row.stock} ${row.unit || ""}` },
            { label: t("products.reorderLevel"), value: row.reorder_level },
            { label: t("common.description"), value: row.description, full: true },
            { label: t("common.createdAt"), value: fmt.date(row.created_at) },
          ]}
        />
      </div>
    );
  },
};

/**
 * Receiving goods changes the average cost. So the edit form sends a cost only when a person typed
 * another number: saving an old or rounded cost must not change it.
 */
export function productPayload(payload, mode, row, { money }) {
  const { cost_price, ...rest } = payload;
  const same = mode === "edit" && money.toBase(money.fromBase(row.cost_price)) === cost_price;
  return same || cost_price === undefined ? rest : payload;
}

/** The values of a new product that starts as a copy. SKU, barcode and stock belong to one product only. */
export function copyOfProduct(row, t) {
  const { name, category_id, brand_id, supplier_id, unit, description, cost_price, selling_price, wholesale_price, reorder_level, image } = row;
  return { name: t("products.copyName", { name }), category_id, brand_id, supplier_id, unit, description, cost_price, selling_price, wholesale_price, reorder_level, image, status: "active" };
}

export default function ProductsPage() {
  const { t } = useI18n();
  const { settings } = useSettings();
  const { can } = useAuth();
  const seesCost = can("products.cost");
  const toast = useToast();
  const [refresh, setRefresh] = useState(0);
  const [adjust, setAdjust] = useState(null);
  const [archive, setArchive] = useState(null);
  const [busy, setBusy] = useState(false);

  const changeStatus = async (row, status) => {
    setBusy(true);
    try {
      await api.update("products", row.id, { name: row.name, sku: row.sku, selling_price: row.selling_price, status });
      toast.success(t(status === "inactive" ? "products.archived" : "products.restored", { name: row.name }));
      setRefresh((x) => x + 1);
    } catch (err) {
      toast.error(errorMessage(err, t));
    } finally {
      setBusy(false);
      setArchive(null);
    }
  };

  const config = useMemo(
    () => ({
      ...productsConfig,
      form: {
        ...productsConfig.form,
        defaults: { ...productsConfig.form.defaults, reorder_level: settings.low_stock_threshold },
        sections: productsConfig.form.sections.map((s) => ({ ...s, fields: s.fields.filter((f) => f.name !== "cost_price" || seesCost) })),
        toPayload: productPayload,
      },
      rowActions: (row, { openForm }) => [
        { key: "adjust", labelKey: "products.adjustStock", icon: SlidersHorizontal, permission: "inventory.adjust", hidden: row.status !== "active", onClick: () => setAdjust(row) },
        { key: "duplicate", labelKey: "common.duplicate", icon: Copy, permission: "products.create", onClick: () => openForm({ mode: "create", initial: copyOfProduct(row, t) }) },
        row.status === "active"
          ? { key: "archive", labelKey: "common.archive", icon: Archive, permission: "products.update", separator: true, onClick: () => setArchive(row) }
          : { key: "restore", labelKey: "common.restore", icon: ArchiveRestore, permission: "products.update", separator: true, onClick: () => changeStatus(row, "active") },
      ],
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settings.low_stock_threshold, seesCost, t]
  );

  return (
    <>
      <ResourcePage config={config} refreshKey={refresh} />
      {adjust && <AdjustStockModal product={adjust} onClose={() => setAdjust(null)} onSaved={() => setRefresh((x) => x + 1)} />}
      <ConfirmDialog
        open={!!archive}
        onClose={() => setArchive(null)}
        onConfirm={() => changeStatus(archive, "inactive")}
        loading={busy}
        variant="primary"
        icon={Archive}
        title={t("products.archiveTitle", { name: archive?.name })}
        description={t("products.archiveHint")}
        confirmLabel={t("common.archive")}
      />
    </>
  );
}
