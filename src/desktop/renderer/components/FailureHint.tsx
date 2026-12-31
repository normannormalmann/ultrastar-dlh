import { Lightbulb } from "lucide-react";
import type { FC } from "react";
import { failureReason } from "../../../core/create/failureReason.ts";
import { useT } from "../i18n/index.tsx";

/**
 * "What you can do" under a failure whose raw text names a known cause
 * (no network, disk full, missing runtime ...). Nothing for a text that
 * does not: a guess would send the user the wrong way.
 */
export const FailureHint: FC<{ detail: string | null | undefined }> = ({
  detail,
}) => {
  const t = useT();
  const reason = failureReason(detail);
  if (reason === null) return null;
  return (
    <p className="muted" style={{ maxWidth: 760 }}>
      <Lightbulb size={14} aria-hidden /> <strong>{t.failureHint.label}</strong>{" "}
      {t.failureHint[reason]}
    </p>
  );
};

export default FailureHint;
