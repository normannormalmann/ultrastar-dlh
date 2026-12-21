import { useEffect, useState } from "react";
import type { Song } from "../../shared/ipcContract.ts";
import { thrownErrorText } from "../errorText.ts";
import { useT } from "../i18n/index.tsx";

export const SearchPreview = ({
  song,
  onClose,
}: {
  song: Song;
  onClose: () => void;
}) => {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  // Kept as the raw rejection so the text follows a language switch.
  const [error, setError] = useState<unknown>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    let active = true;
    setUrl(null);
    setError(null);
    setBroken(false);
    void window.ultrastar
      .searchPreview(song)
      .then((url) => {
        if (active) setUrl(url);
      })
      .catch((error) => {
        if (active) setError(error);
      });
    return () => {
      active = false;
    };
  }, [song]);
  return (
    <section className="search-preview" aria-label={t.search.previewLabel}>
      <strong>
        {song.artist} – {song.title}
      </strong>
      {broken ? (
        <span role="alert">{t.search.previewUnavailable}</span>
      ) : error ? (
        <span role="alert">{thrownErrorText(t, error)}</span>
      ) : url ? (
        // biome-ignore lint/a11y/useMediaCaption: remote music preview has no available caption track
        <audio
          key={url}
          src={url}
          controls
          autoPlay
          onError={() => setBroken(true)}
        />
      ) : (
        <span role="status">{t.search.previewLoading}</span>
      )}
      <button type="button" className="btn small" onClick={onClose}>
        {t.search.previewClose}
      </button>
    </section>
  );
};
