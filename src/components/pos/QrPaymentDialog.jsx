import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { useI18n } from "../../i18n/index.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { useFormat } from "../../context/CurrencyContext.jsx";
import { formatAmount } from "../../services/currency.js";
import { api, errorMessage } from "../../services/api.js";
import { Alert, Button, Modal, Spinner, useToast } from "../ui/index.js";

const CHECK_EVERY = 4500;

/**
 * Shows the QR code of a waiting sale and asks the server every few seconds. Only the
 * server decides that a payment is paid, after the bank confirms it.
 *
 * mode "mock" = local test without a bank; "sit" = bank test system; "production" = real money.
 */
export function QrPaymentDialog({ sale, mode, onPaid, onClose }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const fmt = useFormat();
  const toast = useToast();
  const [status, setStatus] = useState("pending");
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(null);
  const done = useRef(false);
  const waiting = status === "pending";

  const apply = useCallback(
    (result) => {
      if (done.current || !result?.payment || !result?.sale) return;
      setProblem(null);
      setStatus(result.payment.status);
      if (result.payment.status === "paid" && result.sale.payment_status === "paid") {
        done.current = true;
        onPaid({ ...sale, status: result.sale.status, payment_status: "paid" });
      }
    },
    [onPaid, sale]
  );

  const check = useCallback(async () => {
    try {
      apply(await api.checkPayment(sale.payment_id));
    } catch (err) {
      // No answer is not "not paid": keep the code open and keep asking
      setProblem(errorMessage(err, t));
    }
  }, [apply, sale.payment_id, t]);

  useEffect(() => {
    if (!waiting) return undefined;
    let timer;
    let active = true;
    const next = () => {
      timer = setTimeout(async () => {
        await check();
        if (active) next();
      }, CHECK_EVERY);
    };
    next();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [check, waiting]);

  const act = async (name, request) => {
    if (busy) return;
    setBusy(name);
    try {
      await request();
    } catch (err) {
      toast.error(errorMessage(err, t), { duration: 8000 });
    } finally {
      setBusy(null);
    }
  };
  const cancel = () =>
    act("cancel", async () => {
      await api.updateOrder(sale.id, { status: "cancelled" });
      done.current = true;
      toast.info(t("pos.qr.cancelled", { number: sale.number }));
      onClose();
    });

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      closeOnOverlay={false}
      title={t(mode === "production" ? "pos.qr.title" : "pos.qr.testTitle")}
      description={sale.number}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={!!busy} className="w-full sm:w-auto">
            {t("common.close")}
          </Button>
          {waiting && can("orders.update") && (
            <Button variant="danger-outline" onClick={cancel} loading={busy === "cancel"} className="w-full sm:w-auto">
              {t("orders.cancelOrder")}
            </Button>
          )}
          {waiting && mode === "mock" && can("payments.approve") && (
            <Button onClick={() => act("mock", async () => apply(await api.mockConfirmPayment(sale.payment_id)))} loading={busy === "mock"} className="w-full sm:w-auto">
              {t("pos.qr.mockConfirm")}
            </Button>
          )}
          {waiting && mode !== "mock" && (
            <Button onClick={() => act("check", check)} loading={busy === "check"} className="w-full sm:w-auto">
              {t("payments.checkNow")}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {mode !== "production" && <Alert variant="warning">{t("pos.qr.testOnly")}</Alert>}
        {waiting && (
          <div className="flex items-center justify-center gap-2 text-sm text-fg-secondary" role="status">
            <Spinner size="sm" /> {t("pos.qr.waiting")}
          </div>
        )}
        {status === "needs_review" && <Alert variant="warning">{t("pos.qr.needsReview")}</Alert>}
        {["expired", "failed", "cancelled"].includes(status) && <Alert variant="danger">{t("pos.qr.expired")}</Alert>}
        {problem && waiting && <Alert variant="warning">{problem}</Alert>}

        <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface-muted p-5">
          {waiting && sale.qr_data ? <QRCodeSVG value={sale.qr_data} size={200} level="M" marginSize={4} bgColor="#ffffff" fgColor="#000000" title={t("common.qr")} /> : null}
          <p className="text-2xl font-bold text-primary tabular">{formatAmount(sale.total_in_currency, sale.currency)}</p>
          {sale.qr_reference && <p className="break-all text-center font-mono text-xs text-fg-muted">{sale.qr_reference}</p>}
          {waiting && sale.expired_at && <p className="text-center text-xs text-fg-muted">{t("pos.qr.expires", { time: fmt.dateTime(sale.expired_at) })}</p>}
        </div>
        {waiting && <p className="text-center text-xs text-fg-muted">{t("pos.qr.closeHint")}</p>}
      </div>
    </Modal>
  );
}
