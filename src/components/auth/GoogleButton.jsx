import { useState } from "react";
import { useI18n } from "../../i18n/index.jsx";
import { openGoogle } from "../../config/googleSignIn.js";
import { Button } from "../ui/index.js";

/** Continues on the sign-in page of Google. "fields" holds an invitation, if there is one. */
export function GoogleButton({ label, fields }) {
  const { t } = useI18n();
  const [redirecting, setRedirecting] = useState(false);
  return (
    <Button
      type="button"
      className="cursor-pointer"
      size="lg"
      fullWidth
      variant="outline"
      disabled={redirecting}
      onClick={() => {
        setRedirecting(true);
        openGoogle(fields);
      }}
    >
      <span className="flex items-center justify-center gap-3">
        <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
          <path
            fill="#EA4335"
            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 3.08 13.22l7.98 6.19C12.96 13.72 18.05 9.5 24 9.5Z"
          />
          <path
            fill="#4285F4"
            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.75 7.18l7.73 6C44.42 38.1 46.98 31.84 46.98 24.55Z"
          />
          <path
            fill="#FBBC05"
            d="M11.06 28.59A14.4 14.4 0 0 1 10.3 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.9.94 7.59 3.08 10.78l7.98-6.19Z"
          />
          <path
            fill="#34A853"
            d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.14 1.45-4.86 2.3-8.18 2.3-5.95 0-11.04-4.22-12.94-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"
          />
        </svg>
        {redirecting ? t("auth.redirecting") : label}
      </span>
    </Button>
  );
}
