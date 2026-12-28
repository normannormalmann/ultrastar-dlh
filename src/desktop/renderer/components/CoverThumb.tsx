import type { FC } from "react";
import { useEffect, useState } from "react";

/**
 * Cover thumbnail: the cover.jpg of songDir wins; real apiIds fall back to
 * the USDB cover. Imported/reconstructed entries only have the local one.
 */
export const CoverThumb: FC<{ apiId: number; songDir?: string }> = ({
  apiId,
  songDir,
}) => {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const load =
      apiId > 0
        ? window.ultrastar.coverGet(apiId, songDir)
        : songDir
          ? window.ultrastar.coverGetLocal(songDir)
          : Promise.resolve(null);
    void load.then((url) => {
      if (alive) setSrc(url);
    });
    return () => {
      alive = false;
    };
  }, [apiId, songDir]);
  return src ? (
    <img className="cover-thumb" src={src} alt="" />
  ) : (
    <div className="cover-thumb" />
  );
};

export default CoverThumb;
