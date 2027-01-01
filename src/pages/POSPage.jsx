import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  Minus,
  Trash2,
  ShoppingCart,
  X,
  Printer,
  CheckCircle2,
  Banknote,
  CreditCard,
  Landmark,
  ScanBarcode,
  Search,
  Store,
  Zap,
  ShoppingBag,
  Warehouse,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { cn } from "../utils/cn.js";
import { useI18n } from "../i18n/index.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useSettings } from "../context/SettingsContext.jsx";
import { useFormat } from "../context/CurrencyContext.jsx";
import { formatRate, roundTo } from "../services/currency.js";
import { cashRounding, cleanQty, saleTotals, unitPrice } from "../services/saleTotals.js";
import { api, errorKey, errorMessage, requestKey } from "../services/api.js";
import { useDebounce } from "../hooks/index.js";
import { PageHeader } from "../components/layout/PageHeader.jsx";
import { ApprovalDialog } from "../components/pos/ApprovalDialog.jsx";
import { Receipt } from "../components/pos/Receipt.jsx";
import { QtyInput } from "../components/pos/QtyInput.jsx";
import { RefundLookup } from "../components/pos/RefundLookup.jsx";
import {
  Button,
  Card,
  Input,
  Select,
  SearchSelect,
  Field,
  Modal,
  Badge,
  Avatar,
  EmptyState,
  ErrorState,
  Skeleton,
  Tabs,
  Alert,
  useToast,
} from "../components/ui/index.js";

/** POS sell modes. Returns are not a sell mode: they start from the original order. */
const SELL_MODES = [
  { key: "quick", labelKey: "pos.modes.quick", icon: Zap },
  { key: "standard", labelKey: "pos.modes.standard", icon: ShoppingBag },
  { key: "wholesale", labelKey: "pos.modes.wholesale", icon: Warehouse },
];

const PAGE_SIZE = 60;

/** Same code, also when the scanner or the keyboard sends other capital letters. */
const sameCode = (a, b) => !!a && String(a).trim().toLowerCase() === b;

export default function POSPage() {
  const { t } = useI18n();
  const fmt = useFormat();
  const money = fmt.money;
  const { settings, reload: reloadSettings } = useSettings();
  const { user, can } = useAuth();
  const toast = useToast();

  // What the page needs once: branches, categories and the current rate and tax
  const [setup, setSetup] = useState(null);
  const [setupError, setSetupError] = useState(null);
  const [branchId, setBranchId] = useState(null);

  // Products are searched on the server, with the stock of the chosen branch
  const [list, setList] = useState({ rows: [], total: 0, loading: true, error: null });
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [search, setSearch] = useState("");
  const [waitingScans, setWaitingScans] = useState([]);
  const debouncedSearch = useDebounce(search.trim(), 250);
  const [category, setCategory] = useState("all");
  const request = useRef(0);

  const [cart, setCart] = useState([]);
  const [mode, setMode] = useState("standard");
  const [discount, setDiscount] = useState("");
  const [customer, setCustomer] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [method, setMethod] = useState("cash");
  const [received, setReceived] = useState("");
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState(null);
  const [completed, setCompleted] = useState(null);
  const [refundOpen, setRefundOpen] = useState(false);
  // A manager allowed a higher discount or wholesale prices for this sale
  const [approval, setApproval] = useState(null);
  const [approvalOpen, setApprovalOpen] = useState(false);
  // One key per cart: a repeated request (double click, lost connection) saves one sale
  const saleKey = useRef(requestKey());

  const branches = useMemo(() => setup?.branches || [], [setup]);
  const wholesale = mode === "wholesale";
  const price = (product) => unitPrice(product, wholesale);

  const loadSetup = useCallback(async () => {
    setSetupError(null);
    try {
      const [branchRows, categories] = await Promise.all([
        api.branchOptions(),
        // Without this permission the products are simply not grouped
        api.list("categories", { perPage: 200, filters: { status: "active" }, sort: { key: "name", dir: "asc" } }).catch(() => ({ data: [] })),
        // The rate and the tax may have changed since the user signed in
        reloadSettings(),
      ]);
      setSetup({ branches: branchRows, categories: categories.data });
    } catch (e) {
      setSetupError(e);
    }
  }, [reloadSettings]);

  useEffect(() => {
    loadSetup();
  }, [loadSetup]);

  const startBranch = branches.find((b) => b.id === Number(user?.branch_id)) || (branches.length === 1 ? branches[0] : null);
  const startBranchId = startBranch?.id;
  useEffect(() => {
    if (!branchId && startBranchId) setBranchId(startBranchId);
  }, [branchId, startBranchId]);

  const productQuery = useCallback(
    (text, perPage) => ({
      perPage,
      search: text,
      sort: { key: "name", dir: "asc" },
      filters: { status: "active", branch_id: branchId, category_id: category === "all" ? undefined : category },
    }),
    [branchId, category]
  );

  const loadProducts = useCallback(async () => {
    if (!branchId) return;
    const id = ++request.current;
    setList((s) => ({ ...s, loading: true, error: null }));
    try {
      const res = await api.list("products", productQuery(debouncedSearch, limit));
      if (id === request.current) setList({ rows: res.data, total: res.total, loading: false, error: null });
    } catch (error) {
      if (id === request.current) setList((s) => ({ ...s, loading: false, error }));
    }
  }, [branchId, productQuery, debouncedSearch, limit]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    setLimit(PAGE_SIZE);
  }, [debouncedSearch, category, branchId]);

  useEffect(() => {
    setReceived("");
  }, [money.display]);

  /** New prices and stock for the products in the cart (other branch, or a price changed). */
  const refreshCart = async (branch) => {
    if (!cart.length) return;
    const fresh = await Promise.all(cart.map((line) => api.get("products", line.product.id, { branch_id: branch }).catch((e) => (e.status === 404 ? null : line.product))));
    const next = cart.map((line, i) => ({ product: fresh[i], qty: line.qty })).filter((line) => line.product && line.product.status === "active" && line.product.stock > 0);
    const limited = next.map((line) => ({ ...line, qty: Math.min(line.qty, line.product.stock) }));
    if (limited.length < cart.length || limited.some((line, i) => line.qty !== next[i].qty)) toast.warning(t("pos.cartAdjusted"), { duration: 8000 });
    setCart(limited);
  };

  const changeBranch = (id) => {
    setBranchId(id);
    refreshCart(id);
  };

  const inCart = (id) => cart.find((c) => c.product.id === id)?.qty || 0;

  const add = (p) => {
    if (p.stock <= 0) return toast.warning(t("pos.outOfStock"));
    if (inCart(p.id) >= p.stock) return toast.warning(t("pos.exceedsStock"));
    setCart((c) => {
      const ex = c.find((x) => x.product.id === p.id);
      return ex ? c.map((x) => (x.product.id === p.id ? { product: p, qty: Math.min(p.stock, cleanQty(x.qty + 1)) } : x)) : [...c, { product: p, qty: Math.min(p.stock, 1) }];
    });
    return undefined;
  };

  const setQty = (id, qty) => {
    const line = cart.find((x) => x.product.id === id);
    if (!line) return;
    if (qty > line.product.stock) toast.warning(t("pos.exceedsStock"));
    setCart((c) => c.map((x) => (x.product.id === id ? { ...x, qty: Math.min(x.product.stock, qty) } : x)));
  };

  const remove = (id) => setCart((c) => c.filter((x) => x.product.id !== id));

  /** Empty cart, new key: the next sale is a different sale. */
  const resetSale = () => {
    saleKey.current = requestKey();
    setCart([]);
    setDiscount("");
    setCustomer(null);
    setReceived("");
    setPayError(null);
    setApproval(null);
    setPayOpen(false);
    setCartOpen(false);
  };

  /* All totals are in the BASE currency and calculated exactly like the server. */
  const discountPct = roundTo(Math.min(100, Math.max(0, Number(discount) || 0)), 2);
  const taxRate = Number(settings.tax_rate) || 0;
  const { lines, subtotal, discount: discountAmt, tax, total } = saleTotals(cart, { wholesale, discountPercent: discountPct, taxRate });

  const displayTotal = money.fromBase(total);
  // Cash in riel can be rounded, because small notes do not exist (Settings → Currency)
  const cashDiff = cashRounding(displayTotal, money.display, settings.cash_rounding_increment, settings.cash_rounding_method);
  const cashTotal = displayTotal + cashDiff;
  const toPay = method === "cash" ? cashTotal : displayTotal;
  const receivedDisplay = Number(received) || 0;
  const insufficient = method === "cash" && receivedDisplay + 1e-9 < toPay;
  const changeDisplay = method === "cash" ? Math.max(0, roundTo(receivedDisplay - toPay, money.decimals)) : 0;

  /* Above the limit of the role, or wholesale without that permission: a manager must approve. */
  const maxDiscount = Number(user?.max_discount_percent ?? 100);
  const discountTooHigh = discountPct > maxDiscount;
  const wholesaleNotAllowed = wholesale && !can("sales.wholesale");
  const approved = !!approval && approval.branch_id === branchId && (!discountTooHigh || discountPct <= approval.discount_percent) && (!wholesaleNotAllowed || approval.wholesale);
  const needsApproval = cart.length > 0 && (discountTooHigh || wholesaleNotAllowed) && !approved;
  const count = cleanQty(cart.reduce((s, x) => s + x.qty, 0));

  const scan = async (text) => {
    const code = text.toLowerCase();
    const putBack = () => setSearch((now) => now || text);
    try {
      // A scanner is faster than the list on the page, so ask for this code directly
      const { data } = await api.list("products", { ...productQuery(text, 20), filters: { status: "active", branch_id: branchId } });
      const target = data.find((p) => sameCode(p.barcode, code)) || data.find((p) => sameCode(p.sku, code)) || (data.length === 1 ? data[0] : null);
      if (target) return add(target);
      if (!data.length) toast.warning(t("pos.codeNotFound", { code: text }));
      putBack();
    } catch (err) {
      putBack();
      toast.error(errorMessage(err, t));
    }
    return undefined;
  };

  const onSearchKey = (e) => {
    const text = search.trim();
    if (e.key !== "Enter" || !text) return;
    if (!branchId && (setupError || (setup && !startBranch))) {
      toast.warning(t("pos.noBranch"));
      return;
    }
    // Empty at once: the next scan must not be added to this code
    setSearch("");
    if (branchId) scan(text);
    // The page is still loading: a scan must not get lost
    else setWaitingScans((list) => [...list, text]);
  };

  useEffect(() => {
    if (!branchId || !waitingScans.length) return;
    setWaitingScans([]);
    waitingScans.forEach(scan);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only once, when the branch is known
  }, [branchId, waitingScans]);

  const checkout = async () => {
    if (paying) return undefined;
    if (insufficient) return setPayError({ text: t("pos.insufficientPayment") });
    if (!branchId) return setPayError({ text: t("pos.noBranch") });

    setPaying(true);
    setPayError(null);

    try {
      const order = await api.checkout({
        items: cart.map((x) => ({ product_id: x.product.id, qty: x.qty })),
        customer_id: customer?.id ?? null,
        discount_percent: discountPct,
        payment_method: method,
        // Only cash can be more than the total. The server knows the amount of the other methods.
        ...(method === "cash" ? { received: receivedDisplay } : {}),
        currency: money.display,
        mode,
        branch_id: branchId,
        idempotency_key: saleKey.current,
        // The total that the customer saw: the server refuses the sale when a price has changed
        expected_total: total,
        ...(approval ? { approval_token: approval.approval_token } : {}),
      });

      resetSale();
      setCompleted(order);
      toast.success(t("pos.saleCompletedHint", { number: order.number }));
      loadProducts();
    } catch (err) {
      if (err.status === 409) {
        // This cart was already saved by an earlier attempt
        setPayError({ text: errorMessage(err, t), saved: true });
      } else if (err.status === 0 || err.status >= 500) {
        setPayError({ text: `${t(errorKey(err))} ${t("pos.retryHint")}` });
      } else {
        setPayError({ text: errorMessage(err, t) });
        // The approval is too old or was already used
        if (err.errors?.approval_token) setApproval(null);
        if (err.status === 422) {
          // A price, the rate or the stock changed: show the new numbers
          refreshCart(branchId);
          loadProducts();
          reloadSettings().catch(() => {});
        }
      }
    } finally {
      setPaying(false);
    }

    return undefined;
  };

  const quickAmounts = useMemo(() => {
    const set = new Set([cashTotal]);

    money.quick.forEach((n) => {
      const v = Math.ceil(cashTotal / n) * n;
      if (v >= cashTotal) set.add(v);
    });

    return [...set]
      .filter((v) => v > 0)
      .sort((a, b) => a - b)
      .slice(0, 5);
  }, [cashTotal, money.quick]);

  const methods = [
    { key: "cash", label: t("common.cash"), icon: Banknote },
    { key: "card", label: t("common.card"), icon: CreditCard },
    { key: "bank_transfer", label: t("common.bankTransfer"), icon: Landmark },
  ];

  const cartContent = (inModal) => (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <ShoppingCart
            className="h-4 w-4 text-fg-muted"
            aria-hidden="true"
          />
          <h2 className="text-sm font-semibold text-fg">
            {t("pos.cart")}
          </h2>
          <Badge variant="primary">
            {t("pos.itemsInCart", { count })}
          </Badge>
        </div>

        <div className="flex items-center gap-1">
          {cart.length > 0 && (
            <Button
              variant="ghost"
              size="xs"
              onClick={resetSale}
              leftIcon={Trash2}
              className="text-fg-muted"
            >
              {t("pos.clearCart")}
            </Button>
          )}

          {inModal && (
            <Button
              variant="ghost"
              size="sm"
              icon
              onClick={() => setCartOpen(false)}
              aria-label={t("common.close")}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      <div
        className={cn(
          "min-h-0 overflow-y-auto",
          inModal ? "max-h-[40vh]" : "flex-1"
        )}
      >
        {cart.length === 0 ? (
          <EmptyState
            compact
            icon={ShoppingCart}
            title={t("pos.cartEmpty")}
            description={t("pos.cartEmptyHint")}
          />
        ) : (
          <ul className="divide-y divide-border">
            {lines.map(({ product: p, qty, price: unit, total: lineTotal }) => (
              <li
                key={p.id}
                className="flex items-center gap-3 px-4 py-3 animate-rise"
              >
                <Avatar
                  src={p.image}
                  name={p.name}
                  size="sm"
                  shape="square"
                />

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-fg">
                    {p.name}
                  </p>
                  <p className="text-xs text-fg-muted tabular">
                    {fmt.currency(unit)}
                  </p>
                </div>

                <div className="flex items-center rounded-md border border-border">
                  <button
                    type="button"
                    onClick={() =>
                      qty <= 1
                        ? remove(p.id)
                        : setQty(p.id, cleanQty(qty - 1))
                    }
                    className="flex h-8 w-8 items-center justify-center text-fg-secondary transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                    aria-label={`${t("pos.lessOf")} ${p.name}`}
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>

                  <QtyInput value={qty} max={p.stock} onChange={(next) => setQty(p.id, next)} label={`${t("common.quantity")}: ${p.name}`} />

                  <button
                    type="button"
                    onClick={() => add(p)}
                    className="flex h-8 w-8 items-center justify-center text-fg-secondary transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                    aria-label={`${t("pos.moreOf")} ${p.name}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <p className="w-[76px] text-right text-sm font-semibold text-fg tabular">
                  {fmt.currency(lineTotal)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3 border-t border-border bg-surface-muted/60 p-4">
        {setup && branches.length === 0 && (
          <Alert variant="danger">
            <p className="font-semibold">{t("pos.noBranch")}</p>
            <p className="mt-1 text-xs">
              {t("pos.noBranchHint")}
            </p>
          </Alert>
        )}

        <div className="grid grid-cols-2 gap-3">
          {can("customers.view") ? (
            <SearchSelect
              size="sm"
              value={customer}
              onChange={setCustomer}
              search={(text) => api.list("customers", { perPage: 20, search: text, filters: { status: "active", type: wholesale && !text ? "wholesale" : undefined }, sort: { key: "name", dir: "asc" } }).then((r) => r.data)}
              getHint={(c) => (c.type === "wholesale" ? t("common.wholesale") : c.phone)}
              placeholder={t("customers.walkIn")}
              aria-label={t("pos.selectCustomer")}
            />
          ) : (
            <p className="self-center text-sm text-fg-muted">{t("customers.walkIn")}</p>
          )}

          <Input
            size="sm"
            type="number"
            inputMode="decimal"
            min={0}
            max={100}
            step={0.01}
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
            placeholder={t("pos.discountPercent")}
            aria-label={t("pos.discountPercent")}
          />
        </div>

        <dl className="space-y-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-fg-secondary">
              {t("common.subtotal")}
            </dt>
            <dd className="tabular">{fmt.currency(subtotal)}</dd>
          </div>

          {discountAmt > 0 && (
            <div className="flex justify-between">
              <dt className="text-fg-secondary">
                {t("common.discount")} ({discountPct}%)
              </dt>
              <dd className="text-success-dark tabular">
                −{fmt.currency(discountAmt)}
              </dd>
            </div>
          )}

          <div className="flex justify-between">
            <dt className="text-fg-secondary">
              {t("common.tax")} ({taxRate}%)
            </dt>
            <dd className="tabular">{fmt.currency(tax)}</dd>
          </div>

          <div className="flex justify-between border-t border-border pt-2 text-base font-semibold text-fg">
            <dt>{t("common.total")}</dt>
            <dd className="tabular">{fmt.currency(total)}</dd>
          </div>

          {money.display !== money.base && (
            <div className="flex justify-between text-xs text-fg-muted">
              <dt>
                {t("currency.rate", {
                  rate: formatRate(money.rate),
                })}
              </dt>
              <dd className="tabular">
                {fmt.currency(total, {
                  currency: money.base,
                })}
              </dd>
            </div>
          )}
        </dl>

        {needsApproval && (
          <Alert
            variant="warning"
            action={
              <Button size="sm" variant="outline" leftIcon={ShieldCheck} onClick={() => setApprovalOpen(true)}>
                {t("pos.askApproval")}
              </Button>
            }
          >
            {discountTooHigh ? t("pos.discountLimit", { max: maxDiscount }) : t("pos.wholesaleNotAllowed")}
          </Alert>
        )}
        {approved && (discountTooHigh || wholesaleNotAllowed) && <p className="text-sm text-success-dark">{t("pos.approvedBy", { name: approval.approved_by })}</p>}

        <Button
          size="lg"
          fullWidth
          disabled={
            !cart.length ||
            !can("sales.create") ||
            !branchId ||
            total <= 0 ||
            needsApproval
          }
          onClick={() => {
            setReceived(
              mode === "quick" ? String(cashTotal) : ""
            );
            setMethod("cash");
            setPayError(null);
            setPayOpen(true);
          }}
        >
          {t("pos.charge", { amount: fmt.currency(total) })}
        </Button>
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title={t("pos.title")}
        description={t("pos.subtitle")}
        className="mb-4"
        actions={
          <>
            {/* The server sends only the branches where this user may sell */}
            {branches.length > 1 && (
              <Select
                className="min-w-[180px]"
                value={branchId ?? ""}
                onChange={(e) => e.target.value && changeBranch(Number(e.target.value))}
                placeholder={branchId ? undefined : t("pos.selectBranch")}
                options={branches.map((b) => ({ value: b.id, label: b.name }))}
                aria-label={t("pos.selectBranch")}
              />
            )}
            {can("refunds.create") && (
              <Button variant="outline" leftIcon={RotateCcw} onClick={() => setRefundOpen(true)}>
                {t("refunds.action")}
              </Button>
            )}
          <Tabs
            variant="pills"
            size="sm"
            value={mode}
            onChange={setMode}
            tabs={SELL_MODES.map((m) => ({
              key: m.key,
              label: t(m.labelKey),
              icon: m.icon,
            }))}
            aria-label={t("pos.sellMode")}
          />
          </>
        }
      />

      {mode !== "standard" && (
        <Alert
          variant="info"
          className="mb-4"
        >
          {t(`pos.modeHints.${mode}`)}
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 space-y-4">
          <Card className="space-y-3 p-3 sm:p-4">
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={onSearchKey}
              placeholder={t("pos.searchPlaceholder")}
              leftIcon={search ? Search : ScanBarcode}
              size="lg"
              autoFocus
              aria-label={t("common.search")}
              className="[&::-webkit-search-cancel-button]:hidden"
              rightElement={
                search ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    icon
                    onClick={() => setSearch("")}
                    aria-label={t("common.clear")}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                ) : null
              }
            />

            <Tabs
              variant="pills"
              size="sm"
              value={category}
              onChange={setCategory}
              tabs={[
                { key: "all", label: t("common.all") },
                ...(setup?.categories || []).map((c) => ({
                  key: String(c.id),
                  label: c.name,
                })),
              ]}
            />
          </Card>

          {setupError || list.error ? (
            <Card>
              <ErrorState error={setupError || list.error} onRetry={() => (setupError ? loadSetup() : loadProducts())} />
            </Card>
          ) : setup && !branchId ? (
            <Card>
              <EmptyState icon={Store} title={branches.length ? t("pos.selectBranch") : t("pos.noBranch")} description={branches.length ? t("pos.selectBranchHint") : t("pos.noBranchHint")} />
            </Card>
          ) : list.loading && list.rows.length === 0 ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {[...Array(8)].map((_, i) => (
                <Skeleton
                  key={i}
                  className="aspect-4/5 w-full rounded-lg"
                />
              ))}
            </div>
          ) : list.rows.length === 0 ? (
            <Card>
              <EmptyState
                title={t("pos.noProducts")}
                description={t("common.noResultsHint")}
              />
            </Card>
          ) : (
            <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" aria-busy={list.loading}>
              {list.rows.map((p, index) => {
                const q = inCart(p.id);
                const out = p.stock <= 0;
                const low = !out && p.stock <= p.reorder_level;

                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => add(p)}
                    disabled={out}
                    aria-label={`${p.name} — ${fmt.currency(price(p))}`}
                    style={{ "--i": Math.min(index, 16) }}
                    className={cn(
                      "group row-enter card-hover flex flex-col overflow-hidden rounded-lg border bg-surface text-left shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60",
                      q > 0
                        ? "border-primary-300 ring-1 ring-primary-200"
                        : "border-border hover:border-primary-300 hover:shadow"
                    )}
                  >
                    <div className="relative aspect-4/3 w-full overflow-hidden bg-muted">
                      <Avatar
                        src={p.image}
                        name={p.name}
                        size="xl"
                        shape="square"
                        className="h-full w-full rounded-none text-2xl"
                      />

                      {q > 0 && (
                        <span className="absolute right-2 top-2 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-white shadow-sm tabular">
                          {q}
                        </span>
                      )}

                      {out && (
                        <span className="absolute inset-0 flex items-center justify-center bg-surface/80 text-xs font-semibold text-danger">
                          {t("pos.outOfStock")}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-1 flex-col p-3">
                      <p className="line-clamp-2 text-sm font-medium leading-snug text-fg">
                        {p.name}
                      </p>

                      <div className="mt-auto flex items-end justify-between gap-2 pt-2">
                        <span className="text-sm font-semibold text-accent tabular">
                          {fmt.currency(price(p))}
                        </span>

                        <span
                          className={cn(
                            "text-xs tabular",
                            low
                              ? "font-medium text-warning-dark"
                              : "text-fg-muted"
                          )}
                        >
                          {low
                            ? t("pos.onlyLeft", {
                                count: p.stock,
                              })
                            : `${p.stock} ${p.unit}`}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            {list.total > list.rows.length && (
              <div className="flex flex-col items-center gap-2 py-2">
                <p className="text-xs text-fg-muted">{t("pos.showing", { count: list.rows.length, total: list.total })}</p>
                {list.rows.length < 500 && (
                  <Button variant="outline" size="sm" loading={list.loading} onClick={() => setLimit((n) => Math.min(500, n + PAGE_SIZE))}>
                    {t("pos.showMore")}
                  </Button>
                )}
              </div>
            )}
            </>
          )}
        </div>

        <div className="hidden lg:block">
          <Card className="sticky top-20 flex h-[calc(100dvh-6.5rem)] flex-col overflow-hidden">
            {cartContent(false)}
          </Card>
        </div>
      </div>

      <div className="h-20 lg:hidden" aria-hidden="true" />

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface/95 p-3 backdrop-blur lg:hidden">
        <Button
          fullWidth
          size="lg"
          onClick={() => setCartOpen(true)}
          leftIcon={ShoppingCart}
          disabled={!cart.length}
        >
          {t("pos.cart")} ({count}) · {fmt.currency(total)}
        </Button>
      </div>

      <Modal
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        hideHeader
        bodyClassName="p-0"
        size="md"
      >
        {cartContent(true)}
      </Modal>

      {/* Payment */}
      <Modal
        open={payOpen}
        onClose={() => !paying && setPayOpen(false)}
        title={t("pos.payment")}
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setPayOpen(false)}
              disabled={paying}
              className="w-full sm:w-auto"
            >
              {t("common.cancel")}
            </Button>

            <Button
              onClick={checkout}
              loading={paying}
              disabled={payError?.saved}
              leftIcon={CheckCircle2}
              className="w-full sm:w-auto"
            >
              {t("pos.completeSale")}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          {payError && (
            <Alert
              variant={payError.saved ? "warning" : "danger"}
              action={
                payError.saved && (
                  <Button size="sm" variant="outline" onClick={resetSale}>
                    {t("pos.newSale")}
                  </Button>
                )
              }
            >
              {payError.text}
            </Alert>
          )}
          <div className="rounded-lg bg-primary-50 p-4 text-center">
            <p className="text-xs font-medium uppercase tracking-wide text-primary-700">
              {t(toPay === displayTotal ? "common.total" : "pos.toPay")}
            </p>

            <p className="mt-1 text-3xl font-semibold text-primary-700 tabular">
              {money.formatDisplay(toPay)}
            </p>

            {toPay !== displayTotal && (
              <p className="mt-1 text-xs text-fg-secondary tabular">
                {t("common.total")} {money.formatDisplay(displayTotal)} · {t("pos.cashRounding")} {money.formatDisplay(cashDiff, { sign: true })}
              </p>
            )}

            {money.display !== money.base && (
              <p className="mt-1 text-xs text-fg-muted tabular">
                {fmt.currency(total, {
                  currency: money.base,
                })}{" "}
                ·{" "}
                {t("currency.rate", {
                  rate: formatRate(money.rate),
                })}
              </p>
            )}
          </div>

          <div>
            <p className="mb-2 text-sm font-medium text-fg">
              {t("common.paymentMethod")}
            </p>

            <div
              className="grid grid-cols-1 gap-2 sm:grid-cols-3"
              role="radiogroup"
            >
              {methods.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  role="radio"
                  aria-checked={method === m.key}
                  onClick={() => setMethod(m.key)}
                  className={cn(
                    "flex items-center gap-2 rounded-md border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 sm:flex-col sm:gap-1 sm:px-1",
                    method === m.key
                      ? "border-primary bg-primary-50 text-primary-700"
                      : "border-border text-fg-secondary hover:bg-surface-hover"
                  )}
                >
                  <m.icon
                    className="h-4 w-4"
                    aria-hidden="true"
                  />
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {method === "cash" && (
            <Field
              label={`${t("pos.received")} (${money.display})`}
              htmlFor="received"
            >
              <Input
                id="received"
                type="number"
                inputMode="decimal"
                min={0}
                step={money.step}
                addonLeft={money.symbol}
                value={received}
                onChange={(e) => setReceived(e.target.value)}
                size="lg"
                data-autofocus
                className="text-lg tabular"
              />

              <div className="mt-2 flex flex-wrap gap-2">
                {quickAmounts.map((v) => (
                  <Button
                    key={v}
                    variant="outline"
                    size="xs"
                    onClick={() => setReceived(String(v))}
                    className="tabular"
                  >
                    {money.formatDisplay(v)}
                  </Button>
                ))}
              </div>
            </Field>
          )}

          {method === "cash" && (
          <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
            <span className="text-fg-secondary">
              {t("pos.changeDue")}
            </span>

            <span
              className={cn(
                "font-semibold tabular",
                insufficient
                  ? "text-danger"
                  : "text-success-dark"
              )}
            >
              {money.formatDisplay(changeDisplay)}
            </span>
          </div>
          )}
        </div>
      </Modal>

      {approvalOpen && (
        <ApprovalDialog
          branchId={branchId}
          discount={discountTooHigh ? discountPct : 0}
          wholesale={wholesaleNotAllowed}
          onClose={() => setApprovalOpen(false)}
          onApproved={(given) => setApproval({ ...given, branch_id: branchId })}
        />
      )}

      {refundOpen && <RefundLookup onClose={() => setRefundOpen(false)} onSaved={loadProducts} />}

      {/* Receipt */}
      <Modal
        open={!!completed}
        onClose={() => setCompleted(null)}
        hideHeader
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              leftIcon={Printer}
              onClick={() => window.print()}
              className="w-full sm:w-auto"
            >
              {t("pos.printReceipt")}
            </Button>

            <Button
              onClick={() => setCompleted(null)}
              leftIcon={Plus}
              className="w-full sm:w-auto"
            >
              {t("pos.newSale")}
            </Button>
          </>
        }
      >
        {completed && <Receipt sale={completed} />}
      </Modal>
    </>
  );
}
