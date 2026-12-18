import React, { useEffect, useState } from 'react';
import { fetchAuthorizedBlobUrl } from '../../api/client';

interface AuthorizedImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  srcPath: string | null | undefined;
  fallback?: React.ReactNode;
}

export const AuthorizedImage: React.FC<AuthorizedImageProps> = ({
  srcPath,
  alt,
  fallback = null,
  className,
  ...rest
}) => {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => {
    if (!srcPath) return null;
    if (srcPath.startsWith('blob:') || srcPath.startsWith('data:')) {
      return srcPath;
    }
    return null;
  });

  useEffect(() => {
    if (!srcPath) {
      setResolvedUrl(null);
      return;
    }
    if (srcPath.startsWith('blob:') || srcPath.startsWith('data:')) {
      setResolvedUrl(srcPath);
      return;
    }

    let cancelled = false;
    let activeObjectUrl: string | null = null;
    const controller = new AbortController();

    fetchAuthorizedBlobUrl(srcPath, controller.signal)
      .then((blobUrl) => {
        if (cancelled) {
          if (blobUrl.startsWith('blob:')) {
            URL.revokeObjectURL(blobUrl);
          }
          return;
        }
        activeObjectUrl = blobUrl.startsWith('blob:') ? blobUrl : null;
        setResolvedUrl(blobUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedUrl(null);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (activeObjectUrl) {
        URL.revokeObjectURL(activeObjectUrl);
      }
    };
  }, [srcPath]);

  if (!resolvedUrl) {
    return <>{fallback}</>;
  }

  return <img src={resolvedUrl} alt={alt} referrerPolicy="no-referrer" className={className} {...rest} />;
};
