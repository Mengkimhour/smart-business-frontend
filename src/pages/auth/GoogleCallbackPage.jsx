import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useI18n } from "../../i18n/index.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { api, errorMessage, tokenStore } from "../../services/api.js";
import { Button, Alert, Spinner } from "../../components/ui/index.js";
import { BrandMark } from "../../components/layout/Brand.jsx";

// A code works once. React may run the effect twice in development.
const usedCodes = new Set();

/** The server sends the visitor here after Google sign-in, with a code that works once. */
export default function GoogleCallbackPage() {
  const { t } = useI18n();
  const { startSession, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [code] = useState(() => searchParams.get("code"));
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!code || usedCodes.has(code)) return;
    usedCodes.add(code);
    // Remove the code from the address bar and the browser history
    window.history.replaceState(null, "", `${window.location.pathname}#/auth/google/callback`);

    (async () => {
      try {
        const { token } = await api.googleExchange({ code });
        tokenStore.set(token);
        await startSession(await api.me());
        navigate("/", { replace: true });
      } catch (err) {
        tokenStore.clear();
        setError(err?.status === 401 ? t("auth.googleExpired") : errorMessage(err, t));
      }
    })();
  }, [code, startSession, navigate, t]);

  if (isAuthenticated) return <Navigate to="/" replace />;
  if (!code) return <Navigate to="/login" replace />;

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6 text-center shadow-sm">
        <BrandMark size="lg" className="mx-auto" />
        {error ? (
          <>
            <Alert variant="danger" className="mt-4 text-left">
              {error}
            </Alert>
            <Button size="lg" fullWidth className="mt-4" onClick={() => navigate("/login", { replace: true })}>
              {t("auth.backToSignIn")}
            </Button>
          </>
        ) : (
          <div className="mt-6 flex flex-col items-center gap-3 text-sm text-fg-muted" role="status">
            <Spinner />
            {t("auth.signingIn")}
          </div>
        )}
      </div>
    </div>
  );
}
