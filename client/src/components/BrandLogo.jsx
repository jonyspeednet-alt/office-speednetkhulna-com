import React, { useEffect, useState } from 'react';
import {
  BRAND_LOGO_FALLBACK_URL,
  BRAND_LOGO_LOCAL_URL,
  BRAND_LOGO_MARK_URL,
  BRAND_LOGO_URL,
} from '../utils/imagePaths';

let cachedHiResMarkUrl = null;
let hiResExtractionPromise = null;

function extractHiResBrandMark() {
  if (cachedHiResMarkUrl) return Promise.resolve(cachedHiResMarkUrl);
  if (hiResExtractionPromise) return hiResExtractionPromise;
  if (typeof document === 'undefined') return Promise.resolve(null);

  hiResExtractionPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        // Exact normalized bounding box of the full SPEEDNET logo (including "Beyond your imagination" on top and "Internet Service Provider" on bottom, trimmed of blank outer padding)
        const sx = Math.round(img.naturalWidth * 0.131);
        const sy = Math.round(img.naturalHeight * 0.2314);
        const sw = Math.round(img.naturalWidth * 0.7298);
        const sh = Math.round(img.naturalHeight * 0.5322);

        const targetWidth = Math.min(540, sw);
        const targetHeight = Math.round(targetWidth * (sh / sw));

        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);
          cachedHiResMarkUrl = canvas.toDataURL('image/png');
          resolve(cachedHiResMarkUrl);
          return;
        }
      } catch {
        // Fallback to pre-extracted WebP data URI
      }
      resolve(null);
    };
    img.onerror = () => resolve(null);
    img.src = '/speednet_logo.png';
  });

  return hiResExtractionPromise;
}

const BrandLogo = ({ src, variant = 'default', alt = 'Speed Net Khulna', className, style }) => {
  const isMark = variant === 'mark' || src === BRAND_LOGO_MARK_URL;
  const primarySrc = src || (isMark ? cachedHiResMarkUrl || BRAND_LOGO_MARK_URL : BRAND_LOGO_URL);
  const [imgSrc, setImgSrc] = useState(primarySrc);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setImgSrc(primarySrc);
    setAttempt(0);
  }, [primarySrc]);

  useEffect(() => {
    if (!isMark || cachedHiResMarkUrl) return undefined;
    let active = true;
    extractHiResBrandMark().then((hiResUrl) => {
      if (active && hiResUrl) {
        setImgSrc(hiResUrl);
      }
    });
    return () => {
      active = false;
    };
  }, [isMark]);

  const handleError = () => {
    if (attempt === 0) {
      setImgSrc(isMark ? BRAND_LOGO_MARK_URL : BRAND_LOGO_LOCAL_URL);
      setAttempt(1);
      return;
    }
    if (attempt === 1) {
      setImgSrc(BRAND_LOGO_FALLBACK_URL);
      setAttempt(2);
      return;
    }
  };

  return (
    <img
      src={imgSrc || BRAND_LOGO_FALLBACK_URL}
      alt={alt}
      className={className}
      style={style}
      onError={handleError}
    />
  );
};

export default BrandLogo;
