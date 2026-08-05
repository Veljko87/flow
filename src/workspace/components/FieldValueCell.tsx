import { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Pencil, RefreshCw } from 'lucide-react';
import { getAssetBlob, THUMBNAIL_SUFFIX } from '../data/assetStore';
import { ACCEPTED_IMAGE_MIME_TYPES, uploadImageFile } from '../data/imageUpload';
import type { ImageUploadResult } from '../data/imageUpload';
import { fetchLinkTitle, isValidHttpUrl, linkDisplayText } from '../data/linkUtils';
import type { EffectiveValue } from '../data/resolve';
import type { LinkValue } from '../data/types';

/**
 * Type-specific value cells for `image` and `link` fields (Nominal Data
 * brief §4). Every other value type keeps the plain prompt-based editor in
 * NominalDataSheet.tsx — these two need real affordances (upload, drag-drop,
 * a clickable link, an explicit title fetch) that a text prompt can't give.
 */

/** Loads a stored blob as an object URL, revoking it on cleanup or key change. */
function useAssetObjectUrl(key: string | undefined): string | undefined {
  const [url, setUrl] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (key === undefined) {
      setUrl(undefined);
      return;
    }
    let cancelled = false;
    let objectUrl: string | undefined;
    getAssetBlob(key).then((blob) => {
      if (cancelled || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      cancelled = true;
      if (objectUrl !== undefined) URL.revokeObjectURL(objectUrl);
    };
  }, [key]);

  return url;
}

export function ImageFieldCell({
  effective,
  editable,
  onUpload,
}: {
  effective: EffectiveValue;
  editable: boolean;
  onUpload: (result: Extract<ImageUploadResult, { ok: true }>) => void;
}) {
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const value = effective.value?.value;
  const image = value?.type === 'image' ? value.image : undefined;
  const thumbUrl = useAssetObjectUrl(image ? `${image.assetId}${THUMBNAIL_SUFFIX}` : undefined);

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const result = await uploadImageFile(file);
    // A rejected upload must surface a clear error, never fail silently (§4.1).
    if (!result.ok) {
      window.alert(result.error);
      return;
    }
    onUpload(result);
  };

  return (
    <div
      className={`field !flex !min-w-0 flex-1 items-center gap-1.5 !py-1 ${dragOver ? '!border-(--accent)' : ''}`}
      onDragOver={(e) => {
        if (!editable) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        if (!editable) return;
        e.preventDefault();
        setDragOver(false);
        void handleFiles(e.dataTransfer.files);
      }}
    >
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt={image?.altText ?? image?.fileName ?? ''}
          className="h-5 w-5 shrink-0 rounded-sm object-cover"
        />
      ) : (
        <ImageIcon size={12} className="shrink-0 text-ink-4" />
      )}
      <span className="min-w-0 flex-1 truncate text-[11px]" title={image?.fileName}>
        {image?.fileName ?? <span className="text-ink-4">No image</span>}
      </span>
      {editable && (
        <button
          className="shrink-0 text-[10px] text-accent hover:text-(--accent-hover)"
          onClick={() => inputRef.current?.click()}
        >
          {image ? 'Replace' : 'Upload'}
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_IMAGE_MIME_TYPES.join(',')}
        className="hidden"
        onChange={(e) => {
          void handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}

export function LinkFieldCell({
  effective,
  editable,
  onChange,
}: {
  effective: EffectiveValue;
  editable: boolean;
  onChange: (next: LinkValue) => void;
}) {
  const [fetching, setFetching] = useState(false);
  const value = effective.value?.value;
  const link = value?.type === 'link' ? value.link : undefined;

  const editUrl = () => {
    const raw = window.prompt('URL (http:// or https://):', link?.url ?? '');
    if (raw === null) return;
    const trimmed = raw.trim();
    // Reject non-http(s) schemes on entry rather than storing a dead link (§4.2).
    if (!isValidHttpUrl(trimmed)) {
      window.alert('That is not a valid http(s) URL.');
      return;
    }
    onChange({ url: trimmed, label: link?.label });
  };

  const doFetchTitle = async () => {
    if (!link) return;
    setFetching(true);
    const { title, status } = await fetchLinkTitle(link.url);
    setFetching(false);
    onChange({ ...link, fetchedTitle: title ?? link.fetchedTitle, status, lastCheckedAt: new Date().toISOString() });
  };

  if (!link) {
    return editable ? (
      <button className="field !min-w-0 flex-1 !py-1 text-left text-ink-4" onClick={editUrl}>
        — click to add a link
      </button>
    ) : (
      <div className="field !min-w-0 flex-1 !py-1 text-ink-4">—</div>
    );
  }

  return (
    <div className="field !flex !min-w-0 flex-1 items-center gap-1.5 !py-1">
      <a
        href={link.url}
        target="_blank"
        rel="noopener noreferrer"
        className="min-w-0 flex-1 truncate text-accent underline"
        title={link.url}
      >
        {linkDisplayText(link)}
      </a>
      {link.status === 'unreachable' && (
        <span className="shrink-0 text-(--warning)" title="The last title fetch could not reach this URL">
          ⚠
        </span>
      )}
      {editable && (
        <>
          <button
            className="icon-btn !p-0.5 shrink-0"
            title="Fetch page title"
            disabled={fetching}
            onClick={() => void doFetchTitle()}
          >
            <RefreshCw size={10} className={fetching ? 'animate-spin' : ''} />
          </button>
          <button className="icon-btn !p-0.5 shrink-0" title="Edit link" onClick={editUrl}>
            <Pencil size={10} />
          </button>
        </>
      )}
    </div>
  );
}
