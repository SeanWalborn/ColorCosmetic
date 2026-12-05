import { useEffect, useState } from 'react';
import { loadSampleImages } from '../storage/referenceImages';

export default function SamplePhotos({ revisionId }: { revisionId: string }) {
  const [photos, setPhotos] = useState<{ url: string; description: string }[]>([]);
  useEffect(() => {
    let active = true;
    let urls: string[] = [];
    setPhotos([]);
    function refresh() {
      loadSampleImages(revisionId).then(images => {
        if (!active) return;
        urls.forEach(url => URL.revokeObjectURL(url));
        const next = images.map(image => ({ url: URL.createObjectURL(image.blob), description: image.description }));
        urls = next.map(photo => photo.url);
        setPhotos(next);
      }).catch(() => { if (active) setPhotos([]); });
    }
    refresh();
    window.addEventListener('color-cosmetics-images', refresh);
    return () => {
      active = false;
      window.removeEventListener('color-cosmetics-images', refresh);
      urls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [revisionId]);
  return photos.length ? <div className="sample-photos">{photos.map(photo => <img key={photo.url} src={photo.url} alt={photo.description} loading="lazy"/>)}</div> : null;
}
