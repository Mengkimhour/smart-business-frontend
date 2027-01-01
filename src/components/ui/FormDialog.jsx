import { useState } from "react";
import { useI18n } from "../../i18n/index.jsx";
import { errorMessage } from "../../services/api.js";
import { Button } from "./Button.jsx";
import { Alert } from "./Feedback.jsx";
import { Modal } from "./Modal.jsx";

/** A small dialog with one form. It cannot be closed while it is saving. */
export function FormDialog({ title, description, formId, submitLabel, saving, error, onClose, onSubmit, children }) {
  const { t } = useI18n();
  return (
    <Modal
      open
      onClose={saving ? undefined : onClose}
      size="sm"
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving} className="w-full sm:w-auto">
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={formId} loading={saving} className="w-full sm:w-auto">
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={onSubmit} noValidate className="space-y-4">
        {error && <Alert variant="danger">{error}</Alert>}
        {children}
      </form>
    </Modal>
  );
}

/** Runs one request at a time and shows the reason when it fails. */
export function useSubmit(onClose, onSaved) {
  const { t } = useI18n();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const run = async (request) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await request();
      onSaved?.(result);
      onClose();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setSaving(false);
    }
  };
  return { saving, error, setError, run };
}
